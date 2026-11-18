/** The public API the marketing website (LizaMuthoni/Agent-Squared-Website)
 *  calls (T-14): the sample report's headline numbers and the category study
 *  request form. Pure functions only - the routes under app/api/public/ add
 *  storage, email and rate limiting.
 *
 *  Both endpoints are reachable without signing in (middleware.ts lets
 *  /api/public/ through), so they only ever expose the public sample
 *  category and only accept a narrow, validated form. */
import type { EntityVisibility, OverviewMetrics, VisibilityByVertical } from "./metrics";

/** Sites allowed to call the public API from a browser. PUBLIC_SITE_ORIGINS
 *  (comma-separated) replaces the default list; localhost on any port is
 *  always allowed so the website can be developed against a local backend. */
export const DEFAULT_PUBLIC_SITE_ORIGINS = ["https://agentsq.co", "https://www.agentsq.co"];

export function allowedOrigin(origin: string | null, configured?: string | null): string | null {
  if (!origin) return null;
  const allowed = configured?.trim()
    ? configured.split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean)
    : DEFAULT_PUBLIC_SITE_ORIGINS;
  if (allowed.includes(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

export function corsHeaders(origin: string | null, configured?: string | null): Record<string, string> {
  const allowed = allowedOrigin(origin, configured);
  return {
    Vary: "Origin",
    ...(allowed
      ? {
          "Access-Control-Allow-Origin": allowed,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
        }
      : {}),
  };
}

// ---- category study requests ---------------------------------------------

/** Field limits - generous for real requests, small enough that the form
 *  can't be used to store or email arbitrary payloads. */
const FIELD_LIMITS = {
  full_name: 120,
  email: 254,
  company: 160,
  website: 300,
  category: 160,
  competitors: 1000,
  questions: 2000,
} as const;

export type StudyRequestField = keyof typeof FIELD_LIMITS;
export type StudyRequest = Record<StudyRequestField, string>;

const REQUIRED: StudyRequestField[] = ["full_name", "email", "company", "category"];
const MULTILINE: StudyRequestField[] = ["competitors", "questions"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type StudyRequestValidation =
  | { ok: true; request: StudyRequest }
  /** `spam` means the honeypot was filled: the route pretends to succeed. */
  | { ok: false; spam: true }
  | { ok: false; spam: false; error: string; fields: Partial<Record<StudyRequestField, string>> };

/** Checks a submission from the website's study form, which sends the
 *  fields below plus a hidden `trap` field that only bots fill in. */
export function validateStudyRequest(raw: unknown): StudyRequestValidation {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, spam: false, error: "The request must be a JSON object.", fields: {} };
  }
  const body = raw as Record<string, unknown>;
  if (typeof body.trap === "string" && body.trap.trim() !== "") return { ok: false, spam: true };

  const request = {} as StudyRequest;
  const fields: Partial<Record<StudyRequestField, string>> = {};
  for (const [name, limit] of Object.entries(FIELD_LIMITS) as [StudyRequestField, number][]) {
    const value = body[name];
    if (value !== undefined && value !== null && typeof value !== "string") {
      fields[name] = "Must be text";
      continue;
    }
    // Single-line fields lose any line breaks; the two free-text fields keep them.
    const text = MULTILINE.includes(name)
      ? (value ?? "").trim().replace(/\r\n?/g, "\n")
      : (value ?? "").replace(/\s+/g, " ").trim();
    if (REQUIRED.includes(name) && !text) fields[name] = "Required";
    else if (text.length > limit) fields[name] = `Keep it under ${limit} characters`;
    request[name] = text;
  }
  if (request.email && !fields.email && !EMAIL_RE.test(request.email)) fields.email = "Enter a valid email address";
  if (request.website && !fields.website && !/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(request.website)) {
    fields.website = "Enter a valid website";
  }

  const problems = Object.keys(fields);
  if (problems.length > 0) {
    return {
      ok: false,
      spam: false,
      error: `Please check: ${problems.map((p) => p.replace("_", " ")).join(", ")}.`,
      fields,
    };
  }
  return { ok: true, request };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** The team email for a new study request. Every value comes from a public
 *  form, so all of it is escaped. */
export function studyRequestEmail(request: StudyRequest): { subject: string; html: string } {
  const row = (label: string, value: string) =>
    `<tr><td style="padding:2px 12px 2px 0;color:#666">${label}</td><td>${escapeHtml(value) || "-"}</td></tr>`;
  const block = (label: string, value: string) =>
    `<p style="margin:16px 0 4px;color:#666">${label}</p><div style="white-space:pre-wrap">${escapeHtml(value) || "-"}</div>`;
  return {
    // Subjects are plain text; strip line breaks so a value can't add headers.
    subject: `Category study request: ${request.company} (${request.category})`.replace(/[\r\n]+/g, " "),
    html: [
      "<p>A new category study request came in from the website.</p>",
      "<table>",
      row("Name", request.full_name),
      row("Email", request.email),
      row("Company", request.company),
      row("Website", request.website),
      row("Category", request.category),
      "</table>",
      block("Competitors", request.competitors),
      block("Questions they want asked", request.questions),
    ].join("\n"),
  };
}

// ---- sample report summary -----------------------------------------------

export interface PublicSampleSummary {
  category: string;
  brand: string;
  sessions: number;
  questions: number;
  agents: number;
  sites_read: number;
  /** Shares as 0-1 fractions, as in the dashboard's metrics. */
  brand_first_pct: number;
  brand_seen_pct: number;
  reads_outside_brand_pct: number;
  /** The brand and its five most-picked competitors. */
  leaderboard: { name: string; role: "brand" | "competitor"; first_pct: number; seen_pct: number }[];
  verticals: { vertical: string; sessions: number; brand_first_pct: number; brand_seen_pct: number }[];
}

/** Shapes the cached dashboard metrics into the website's summary. Only
 *  aggregate numbers leave - no sessions, prompts, pages or fixes. */
export function buildSampleSummary(
  category: string,
  overview: OverviewMetrics,
  visibility: EntityVisibility[],
  byVertical: VisibilityByVertical[]
): PublicSampleSummary {
  const brand = visibility.find((v) => v.role === "brand");
  const rivals = visibility
    .filter((v) => v.role === "competitor")
    .sort((a, b) => b.first_pct - a.first_pct || b.seen_pct - a.seen_pct)
    .slice(0, 5);
  return {
    category,
    brand: overview.brand_name,
    sessions: overview.n_sessions,
    questions: overview.n_questions,
    agents: overview.n_agents,
    sites_read: overview.n_sites_read,
    brand_first_pct: overview.brand_first_pct,
    brand_seen_pct: overview.brand_seen_pct,
    reads_outside_brand_pct: overview.pct_reads_not_brand,
    leaderboard: [...(brand ? [brand] : []), ...rivals].map((v) => ({
      name: v.name,
      role: v.role,
      first_pct: v.first_pct,
      seen_pct: v.seen_pct,
    })),
    verticals: byVertical.map((v) => {
      const row = v.entities.find((e) => e.entity_id === overview.brand_entity_id);
      return {
        vertical: v.vertical,
        sessions: v.n_sessions,
        brand_first_pct: row?.first_pct ?? 0,
        brand_seen_pct: row?.seen_pct ?? 0,
      };
    }),
  };
}
