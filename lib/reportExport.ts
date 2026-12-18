// Shared report-building logic for the "export a report" command-center
// feature (CSV download, PDF download, and Google Sheets export) - one
// source of truth for report content so all three formats stay in sync.
import { REPORT_TABLE, writeReportBatch } from "./reportBrand";
import { considered } from "./outcomes";
import { realBuildsOutput } from "./mcpOutput";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { getOverview, getVisibility, getSources } from "./metrics";
import { getFixes, getSessionsList } from "./queries";
import { getEnv } from "./env";
import { buildAuthorizeUrl, isProviderConfigured } from "./integrations";

export interface ReportData {
  category: string;
  overview: Awaited<ReturnType<typeof getOverview>>;
  visibility: Awaited<ReturnType<typeof getVisibility>>;
  sources: Awaited<ReturnType<typeof getSources>>;
  fixes: Awaited<ReturnType<typeof getFixes>>;
  sessions: Awaited<ReturnType<typeof getSessionsList>>;
}

export async function getReportData(category: string): Promise<ReportData> {
  const [overview, visibility, sources, fixes, sessions] = await Promise.all([
    getOverview(category),
    getVisibility(category),
    getSources(category),
    getFixes(category),
    getSessionsList(category),
  ]);
  return { category, overview, visibility, sources, fixes, sessions };
}

/** Sectioned rows shared by the CSV, PDF, and Google Sheets outputs - each
 *  inner array is [] for a blank line, a single-cell array for a section
 *  heading, or a full row of columns. */
export function buildReportRows(data: ReportData): (string | number)[][] {
  const { overview, visibility, sources, fixes, sessions } = data;
  const rows: (string | number)[][] = [];

  rows.push(["Overview"]);
  rows.push(["Brand", "Installed %", "Considered %", "Sessions", "Developer prompts", "Sites read"]);
  if (overview) {
    rows.push([
      overview.brand_name,
      Math.round(overview.brand_first_pct * 100),
      Math.round(considered(overview.brand_seen_pct, overview.brand_first_pct) * 100),
      overview.n_sessions,
      overview.n_questions,
      overview.n_sites_read,
    ]);
  }
  rows.push([]);

  // J-10: what sandbox builds actually installed, apart from the answer numbers above.
  const builds = realBuildsOutput(overview?.measured_installs);
  rows.push(["Installed in real builds"]);
  if (builds) {
    rows.push(["Builds", "Installed %", "Considered, not installed %", "Configured correctly % of installs", "Task completed % of installs", "Installed instead"]);
    rows.push([
      builds.builds,
      builds.brand_installed_pct,
      builds.brand_considered_not_installed_pct ?? "",
      builds.brand_configured_correctly_pct ?? "",
      builds.brand_task_completed_pct ?? "not measured",
      builds.installed_instead.map((v) => `${v.name} (${v.builds})`).join(", "),
    ]);
  } else {
    rows.push(["Not measured yet"]);
  }
  rows.push([]);

  rows.push(["Visibility by vendor"]);
  rows.push(["Vendor", "Role", "Installed %", "Considered %", "SOV %"]);
  for (const v of visibility) {
    rows.push([v.name, v.role, Math.round(v.first_pct * 100), Math.round(considered(v.seen_pct, v.first_pct) * 100), Math.round(v.sov_pct * 100)]);
  }
  rows.push([]);

  rows.push(["Top sources"]);
  rows.push(["Domain", "% of sessions", "n pages", "% cited"]);
  for (const s of sources.slice(0, 25)) {
    rows.push([s.domain, Math.round(s.pct_sessions * 100), s.n_pages, Math.round(s.pct_cited * 100)]);
  }
  rows.push([]);

  rows.push(["Fix list"]);
  rows.push(["Rank", "Title", "Action", "Status", "Uplift estimate"]);
  for (const f of fixes) {
    rows.push([f.rank, f.title, f.action, f.status, f.uplift_estimate ?? ""]);
  }
  rows.push([]);

  rows.push(["Test results"]);
  rows.push(["Session", "Vertical", "Agent", "Asked at", "Prompt", "Installed", "Brand position", "Sources read"]);
  for (const s of sessions) {
    rows.push([
      s.session_id,
      s.vertical,
      s.agent,
      s.asked_at,
      s.prompt.slice(0, 160),
      s.winner ?? "-",
      s.brand_position ?? "not considered",
      s.n_sources,
    ]);
  }

  return rows;
}

function csvEscape(value: string | number): string {
  const s = String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function rowsToCsv(rows: (string | number)[][]): string {
  return rows.map((row) => row.map(csvEscape).join(",")).join("\n");
}

const PAGE_WIDTH = 612; // US Letter, points
const PAGE_HEIGHT = 792;
const MARGIN = 40;
const LINE_HEIGHT = 13;
const FONT_SIZE = 9;
const HEADING_FONT_SIZE = 13;

/** Renders the same sectioned rows as a simple, readable (not fancy) PDF -
 *  one column per cell joined with consistent spacing, wrapping to a new
 *  page when a page fills up. No table-layout library needed since columns
 *  are rendered as fixed-width text, which is plenty for a data export. */
export async function buildReportPdf(data: ReportData, title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  function newPage() {
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - MARGIN;
  }

  function ensureSpace() {
    if (y < MARGIN + LINE_HEIGHT) newPage();
  }

  function drawLine(text: string, opts: { bold?: boolean; size?: number } = {}) {
    ensureSpace();
    const size = opts.size ?? FONT_SIZE;
    page.drawText(text, { x: MARGIN, y, size, font: opts.bold ? boldFont : font, color: rgb(0.1, 0.1, 0.1) });
    y -= opts.size ? opts.size + 6 : LINE_HEIGHT;
  }

  drawLine(title, { bold: true, size: 16 });
  y -= 6;

  const rows = buildReportRows(data);
  for (const row of rows) {
    if (row.length === 0) {
      y -= 6;
      continue;
    }
    if (row.length === 1) {
      ensureSpace();
      y -= 4;
      drawLine(String(row[0]), { bold: true, size: HEADING_FONT_SIZE });
      continue;
    }
    const line = row
      .map((cell) => String(cell))
      .join("  |  ")
      .slice(0, 180);
    drawLine(line);
  }

  return doc.save();
}

export async function refreshGoogleToken(refreshToken: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: getEnv("GOOGLE_CLIENT_ID") ?? "",
      client_secret: getEnv("GOOGLE_CLIENT_SECRET") ?? "",
    }),
  });
  const json = (await res.json()) as { access_token?: string; error?: string };
  if (!res.ok || !json.access_token) throw new Error(json.error || "Failed to refresh Google token");
  return json.access_token;
}

class PartialSheetsExportError extends Error {
  constructor(message: string, readonly spreadsheetId: string, readonly url: string) {
    super(message);
    this.name = "PartialSheetsExportError";
  }
}

async function createSheet(accessToken: string, title: string, rows: (string | number)[][]): Promise<{ url: string; spreadsheetId: string }> {
  const createRes = await fetch("https://sheets.googleapis.com/v4/spreadsheets", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ properties: { title } }),
  });
  const created = (await createRes.json()) as { spreadsheetId?: string; spreadsheetUrl?: string; error?: { message?: string } };
  if (!createRes.ok || !created.spreadsheetId) {
    throw new Error(created.error?.message || "Failed to create spreadsheet");
  }

  const appendResponse = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${created.spreadsheetId}/values/A1:append?valueInputOption=RAW`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ values: rows }),
    }
  );
  if (!appendResponse.ok) {
    const text = await appendResponse.text().catch(() => "");
    throw new PartialSheetsExportError(text || `Google Sheets append returned ${appendResponse.status}.`, created.spreadsheetId, created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}`);
  }

  return {
    url: created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}`,
    spreadsheetId: created.spreadsheetId,
  };
}

export type SheetsExportResult = { ok: true; url: string; spreadsheetId: string } | { ok: false; connectUrl?: string; error?: string; url?: string; spreadsheetId?: string };

/** Non-fatal - a failed log write should never break the actual export. */
async function logSheetExport(category: string, title: string, url: string): Promise<void> {
  try {
    const { recordSheetExport } = await import("./supabase");
    await recordSheetExport(category, title, url);
  } catch {
    // Ignored on purpose.
  }
}

/** Shared by /api/export/sheets (explicit button) and the chatbot's
 *  LLM-free "export to sheets" intent - one place that owns connecting,
 *  refreshing, and creating the sheet. */
export async function exportReportToGoogleSheets(category: string): Promise<SheetsExportResult> {
  if (!isProviderConfigured("google_sheets")) {
    return { ok: false, error: "Google Sheets export isn't configured on the server yet (missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET)." };
  }
  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return { ok: false, error: "Not configured on the server." };
  }

  const { getIntegrationTokens, saveIntegration } = await import("./supabase");
  const tokens = await getIntegrationTokens(category, "google_sheets");
  if (!tokens) {
    return { ok: false, connectUrl: buildAuthorizeUrl("google_sheets", category) };
  }

  const data = await getReportData(category);
  const rows = buildReportRows(data);
  const title = `${data.overview?.brand_name ?? category} visibility report - ${new Date().toISOString().slice(0, 10)}`;

  try {
    const sheet = await createSheet(tokens.access_token, title, rows);
    await logSheetExport(category, title, sheet.url);
    return { ok: true, ...sheet };
  } catch (err) {
    if (err instanceof PartialSheetsExportError) return { ok: false, error: err.message, url: err.url, spreadsheetId: err.spreadsheetId };
    if (tokens.refresh_token) {
      try {
        const newAccessToken = await refreshGoogleToken(tokens.refresh_token);
        await saveIntegration(category, "google_sheets", newAccessToken, tokens.refresh_token);
        const sheet = await createSheet(newAccessToken, title, rows);
        await logSheetExport(category, title, sheet.url);
        return { ok: true, ...sheet };
      } catch (retryErr) {
        if (retryErr instanceof PartialSheetsExportError) return { ok: false, error: retryErr.message, url: retryErr.url, spreadsheetId: retryErr.spreadsheetId };
        return { ok: false, error: retryErr instanceof Error ? retryErr.message : String(retryErr) };
      }
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export type AirtableExportResult = ({ ok: true; url: string; recordIds: string[] } | { ok: false; needsConnect?: boolean; error?: string; url?: string; recordIds?: string[] }) & { tableName?: string };

/** Creates records in the AgentSq report table inside the client's
 *  connected Airtable base - one record per report row, tagged with which
 *  section it belongs to (Overview/Visibility/Sources/Fixes/Test results),
 *  so the raw data is queryable/filterable in Airtable instead of just a
 *  flat export. Airtable caps batches at 10 records per request. */
export async function exportReportToAirtable(category: string): Promise<AirtableExportResult> {
  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return { ok: false, error: "Not configured on the server." };
  }

  const supabaseModule = await import("./supabase");
  const tokens = await supabaseModule.getIntegrationTokens(category, "airtable");
  if (!tokens) {
    return { ok: false, needsConnect: true, error: "Airtable isn't connected yet for this category." };
  }
  // account_label doubles as the base id for this provider (see
  // /api/fixes/airtable).
  const connected = await supabaseModule.listConnectedProviders(category);
  const baseId = connected["airtable"]?.account_label;
  if (!baseId) {
    return { ok: false, error: "Missing Airtable base id - reconnect Airtable." };
  }

  const data = await getReportData(category);
  const rows = buildReportRows(data);

  let currentSection = "Overview";
  const records: { fields: Record<string, string | number> }[] = [];
  for (const row of rows) {
    if (row.length === 0) continue;
    if (row.length === 1) {
      currentSection = String(row[0]);
      continue;
    }
    const fields: Record<string, string | number> = { Section: currentSection };
    row.forEach((cell, i) => {
      fields[`Col ${i + 1}`] = cell;
    });
    records.push({ fields });
  }

  let tableName = REPORT_TABLE;
  const recordIds: string[] = [];
  try {
    for (let i = 0; i < records.length; i += 10) {
      const batch = records.slice(i, i + 10);
      const { response: res, table } = await writeReportBatch(
        (name) => fetch(`https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(name)}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${tokens.access_token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ records: batch, typecast: true }),
        }),
        tableName,
        i === 0
      );
      tableName = table;
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Airtable API returned ${res.status}: ${text}`);
      }
      const created = await res.json() as { records?: Array<{ id?: string }> };
      recordIds.push(...(created.records ?? []).map((record) => record.id).filter((id): id is string => !!id));
    }
    return { ok: true, url: `https://airtable.com/${baseId}`, tableName, recordIds };
  } catch (err) {
    return { ok: false, url: `https://airtable.com/${baseId}`, tableName, recordIds, error: err instanceof Error ? err.message : String(err) };
  }
}

