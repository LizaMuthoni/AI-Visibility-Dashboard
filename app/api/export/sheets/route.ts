// POST /api/export/sheets - "command center" export to Google Sheets
// (client feedback item 2: "connect to Google Sheets ... so people can see
// more detail"). Creates a new spreadsheet in the client's connected Google
// account and fills it with the same report as /api/export/report's CSV.
//
// Requires GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET to be set (see
// lib/integrations.ts's "google_sheets" provider) and the client to have
// connected their Google account via /api/integrations/google_sheets -
// until then this returns a connectUrl so the UI can send them to connect.
import { NextRequest, NextResponse } from "next/server";
import { getOverview, getVisibility, getSources } from "@/lib/metrics";
import { getFixes } from "@/lib/queries";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { buildAuthorizeUrl, isProviderConfigured } from "@/lib/integrations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function refreshGoogleToken(refreshToken: string): Promise<string> {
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

async function createSheet(accessToken: string, title: string, rows: (string | number)[][]): Promise<string> {
  const createRes = await fetch("https://sheets.googleapis.com/v4/spreadsheets", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ properties: { title } }),
  });
  const created = (await createRes.json()) as { spreadsheetId?: string; spreadsheetUrl?: string; error?: { message?: string } };
  if (!createRes.ok || !created.spreadsheetId) {
    throw new Error(created.error?.message || "Failed to create spreadsheet");
  }

  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${created.spreadsheetId}/values/A1:append?valueInputOption=RAW`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ values: rows }),
    }
  );

  return created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}`;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);

  let category: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category : null);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  if (!isProviderConfigured("google_sheets")) {
    return NextResponse.json(
      { ok: false, error: "Google Sheets export isn't configured on the server yet (missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET)." },
      { status: 500 }
    );
  }

  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return NextResponse.json({ ok: false, error: "Not configured on the server." }, { status: 500 });
  }

  const { getIntegrationTokens, saveIntegration } = await import("@/lib/supabase");
  const tokens = await getIntegrationTokens(category, "google_sheets");
  if (!tokens) {
    return NextResponse.json({ ok: false, connectUrl: buildAuthorizeUrl("google_sheets", category) });
  }

  const [overview, visibility, sources, fixes] = await Promise.all([
    getOverview(category),
    getVisibility(category),
    getSources(category),
    getFixes(category),
  ]);

  const rows: (string | number)[][] = [
    [`${overview?.brand_name ?? category} - Agent Squared report`],
    [],
    ["Overview"],
    ["Brand", "Installed first %", "Seen %", "Sessions", "Buyer questions", "Sites read"],
    ...(overview
      ? [[
          overview.brand_name,
          Math.round(overview.brand_first_pct * 100),
          Math.round(overview.brand_seen_pct * 100),
          overview.n_sessions,
          overview.n_questions,
          overview.n_sites_read,
        ]]
      : []),
    [],
    ["Visibility by vendor"],
    ["Vendor", "Role", "Installed first %", "Seen %", "SOV %"],
    ...visibility.map((v) => [v.name, v.role, Math.round(v.first_pct * 100), Math.round(v.seen_pct * 100), Math.round(v.sov_pct * 100)]),
    [],
    ["Top sources"],
    ["Domain", "% of sessions", "n pages", "% cited"],
    ...sources.slice(0, 25).map((s) => [s.domain, Math.round(s.pct_sessions * 100), s.n_pages, Math.round(s.pct_cited * 100)]),
    [],
    ["Fix list"],
    ["Rank", "Title", "Action", "Status", "Uplift estimate"],
    ...fixes.map((f) => [f.rank, f.title, f.action, f.status, f.uplift_estimate ?? ""]),
  ];

  const title = `${overview?.brand_name ?? category} visibility report - ${new Date().toISOString().slice(0, 10)}`;

  try {
    const url = await createSheet(tokens.access_token, title, rows);
    return NextResponse.json({ ok: true, url });
  } catch (err) {
    // Access token likely expired - refresh once and retry before giving up.
    if (tokens.refresh_token) {
      try {
        const newAccessToken = await refreshGoogleToken(tokens.refresh_token);
        await saveIntegration(category, "google_sheets", newAccessToken, tokens.refresh_token);
        const url = await createSheet(newAccessToken, title, rows);
        return NextResponse.json({ ok: true, url });
      } catch (retryErr) {
        return NextResponse.json(
          { ok: false, error: retryErr instanceof Error ? retryErr.message : String(retryErr) },
          { status: 500 }
        );
      }
    }
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
