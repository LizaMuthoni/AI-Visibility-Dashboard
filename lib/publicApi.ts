/** The public API the marketing website (LizaMuthoni/Agent-Squared-Website)
 *  calls (T-14): the sample report's headline numbers, the category study
 *  request form and the request-access form (J-05). Pure functions only - the routes under app/api/public/ add
 *  storage, email and rate limiting.
 *
 *  These endpoints are reachable without signing in (middleware.ts lets
 *  /api/public/ through), so they only ever expose the public sample
 *  category and only accept a narrow, validated form. */
import type { EntityVisibility, OverviewMetrics, VisibilityByVertical } from "./metrics";
import { REPLY_WITHIN_DAYS, wantsSampleReport } from "./accessRequests";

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

/** Whether a form post may be handled: no Origin (not a browser), the app's
 *  own pages (Origin on the request's Host, e.g. app/request-access), or an
 *  allowed site. */
export function acceptsOrigin(origin: string | null, host: string | null, configured?: string | null): boolean {
  if (!origin) return true;
  if (allowedOrigin(origin, configured)) return true;
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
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

// ---- public form validation ----------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WEBSITE_RE = /^(https?:\/\/)?[^\s/]+\.[^\s]+$/i;

interface FormSpec<F extends string> {
  /** Field limits - generous for real requests, small enough that the form
   *  can't be used to store or email arbitrary payloads. */
  limits: Record<F, number>;
  required: F[];
  /** Free-text fields that keep their line breaks. */
  multiline: F[];
}

export type FormValidation<F extends string> =
  | { ok: true; request: Record<F, string> }
  /** `spam` means the honeypot was filled: the route pretends to succeed. */
  | { ok: false; spam: true }
  | { ok: false; spam: false; error: string; fields: Partial<Record<F, string>> };

/** Checks a submission from one of the website's forms. Every form sends its
 *  fields plus a hidden `trap` field that only bots fill in; `email` and
 *  `website`, when the form has them, must look like an email and a site. */
function validateForm<F extends string>(raw: unknown, spec: FormSpec<F>): FormValidation<F> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, spam: false, error: "The request must be a JSON object.", fields: {} };
  }
  const body = raw as Record<string, unknown>;
  if (typeof body.trap === "string" && body.trap.trim() !== "") return { ok: false, spam: true };

  const request = {} as Record<F, string>;
  const fields: Partial<Record<F, string>> = {};
  for (const [name, limit] of Object.entries(spec.limits) as [F, number][]) {
    const value = body[name];
    if (value !== undefined && value !== null && typeof value !== "string") {
      fields[name] = "Must be text";
      continue;
    }
    // Single-line fields lose any line breaks; free-text fields keep them.
    const text = spec.multiline.includes(name)
      ? (value ?? "").trim().replace(/\r\n?/g, "\n")
      : (value ?? "").replace(/\s+/g, " ").trim();
    if (spec.required.includes(name) && !text) fields[name] = "Required";
    else if (text.length > limit) fields[name] = `Keep it under ${limit} characters`;
    request[name] = text;
  }
  const values = request as Record<string, string>;
  const problems = fields as Record<string, string>;
  if (values.email && !problems.email && !EMAIL_RE.test(values.email)) problems.email = "Enter a valid email address";
  if (values.website && !problems.website && !WEBSITE_RE.test(values.website)) problems.website = "Enter a valid website";

  const names = Object.keys(fields);
  if (names.length > 0) {
    return {
      ok: false,
      spam: false,
      error: `Please check: ${names.map((p) => p.replace("_", " ")).join(", ")}.`,
      fields,
    };
  }
  return { ok: true, request };
}

// ---- category study requests ---------------------------------------------

const STUDY_FORM: FormSpec<"full_name" | "email" | "company" | "website" | "category" | "competitors" | "questions"> = {
  limits: {
    full_name: 120,
    email: 254,
    company: 160,
    website: 300,
    category: 160,
    competitors: 1000,
    questions: 2000,
  },
  required: ["full_name", "email", "company", "category"],
  multiline: ["competitors", "questions"],
};

export type StudyRequestField = keyof typeof STUDY_FORM.limits;
export type StudyRequest = Record<StudyRequestField, string>;
export type StudyRequestValidation = FormValidation<StudyRequestField>;

/** Checks a submission from the website's study form. */
export function validateStudyRequest(raw: unknown): StudyRequestValidation {
  return validateForm(raw, STUDY_FORM);
}

// ---- access requests (J-05) ----------------------------------------------

const ACCESS_FORM: FormSpec<"full_name" | "email" | "company" | "website" | "note"> = {
  limits: {
    full_name: 120,
    email: 254,
    company: 160,
    website: 300,
    note: 2000,
  },
  required: ["full_name", "email", "company"],
  multiline: ["note"],
};

export type AccessRequestField = keyof typeof ACCESS_FORM.limits;
export type AccessRequest = Record<AccessRequestField, string>;
export type AccessRequestValidation = FormValidation<AccessRequestField>;

/** Checks a submission from the website's Request access form (J-04): name,
 *  email, company, optional website and an optional note. */
export function validateAccessRequest(raw: unknown): AccessRequestValidation {
  return validateForm(raw, ACCESS_FORM);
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

/** The team email for a new access request. Every value comes from a
 *  public form, so all of it is escaped. inboxUrl links to the access
 *  requests on the Clients page, where the team invites or declines (ADM-04). */
export function accessRequestEmail(request: AccessRequest, opts: { inboxUrl?: string } = {}): { subject: string; html: string } {
  const row = (label: string, value: string) =>
    `<tr><td style="padding:2px 12px 2px 0;color:#666">${label}</td><td>${escapeHtml(value) || "-"}</td></tr>`;
  const sample = wantsSampleReport(request.note);
  const inbox = opts.inboxUrl
    ? `<p style="margin-top:16px"><a href="${escapeHtml(opts.inboxUrl)}">Open access requests in AgentSq</a> to invite or decline them.</p>`
    : "";
  return {
    subject: `${sample ? "Sample report request" : "Access request"}: ${request.company} (${request.full_name})`.replace(/[\r\n]+/g, " "),
    html: [
      sample
        ? "<p>Someone asked for a sample report from AgentSq.</p>"
        : "<p>Someone asked for access to AgentSq.</p>",
      "<table>",
      row("Name", request.full_name),
      row("Email", request.email),
      row("Company", request.company),
      row("Website", request.website),
      "</table>",
      `<p style="margin:16px 0 4px;color:#666">Note</p><div style="white-space:pre-wrap">${escapeHtml(request.note) || "-"}</div>`,
      inbox,
      `<p style="color:#666">The website promises a reply within ${REPLY_WITHIN_DAYS} working days. Reply to this email to reach them.</p>`,
    ]
      .filter(Boolean)
      .join("\n"),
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
