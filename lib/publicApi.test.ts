import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptsOrigin,
  accessRequestEmail,
  allowedOrigin,
  buildSampleSummary,
  corsHeaders,
  studyRequestEmail,
  validateAccessRequest,
  validateStudyRequest,
} from "./publicApi";
import type { EntityVisibility, OverviewMetrics } from "./metrics";

const FORM = {
  full_name: " Ada Lovelace ",
  email: "ada@example.com",
  company: "Analytical Engines",
  website: "engines.example.com",
  category: "Image APIs",
  competitors: "imgix, ImageKit",
  questions: "",
  trap: "",
};

test("only our sites and localhost may call the public API from a browser", () => {
  assert.equal(allowedOrigin("https://agentsq.co"), "https://agentsq.co");
  assert.equal(allowedOrigin("https://www.agentsq.co"), "https://www.agentsq.co");
  assert.equal(allowedOrigin("http://localhost:8080"), "http://localhost:8080");
  assert.equal(allowedOrigin("http://127.0.0.1"), "http://127.0.0.1");
  assert.equal(allowedOrigin("https://agentsq.co.evil.example"), null);
  assert.equal(allowedOrigin("http://agentsq.co"), null);
  assert.equal(allowedOrigin(null), null);
  // A configured list replaces the defaults; localhost stays allowed.
  assert.equal(allowedOrigin("https://agentsq.co", "https://staging.agentsq.co/"), null);
  assert.equal(allowedOrigin("https://staging.agentsq.co", "https://staging.agentsq.co/"), "https://staging.agentsq.co");
  assert.equal(allowedOrigin("http://localhost:3000", "https://staging.agentsq.co"), "http://localhost:3000");

  assert.equal(corsHeaders("https://agentsq.co")["Access-Control-Allow-Origin"], "https://agentsq.co");
  assert.deepEqual(corsHeaders("https://evil.example"), { Vary: "Origin" });
});

test("the app's own pages may post forms, as well as our sites", () => {
  const host = "app.agentsq.co";
  assert.equal(acceptsOrigin("https://app.agentsq.co", host), true);
  assert.equal(acceptsOrigin("https://agentsq.co", host), true);
  assert.equal(acceptsOrigin(null, host), true);
  assert.equal(acceptsOrigin("https://evil.example", host), false);
  assert.equal(acceptsOrigin("https://app.agentsq.co.evil.example", host), false);
  assert.equal(acceptsOrigin("https://evil.example", null), false);
  assert.equal(acceptsOrigin("not a url", host), false);
});

test("a complete study request is trimmed and accepted", () => {
  const result = validateStudyRequest({ ...FORM, category: "Image\r\nAPIs", questions: "One\r\nTwo " });
  assert.ok(result.ok);
  assert.equal(result.request.full_name, "Ada Lovelace");
  // Line breaks only survive in the free-text fields.
  assert.equal(result.request.category, "Image APIs");
  assert.equal(result.request.questions, "One\nTwo");
  assert.ok(!("trap" in result.request));
});

test("missing, invalid and oversized fields are all reported", () => {
  const result = validateStudyRequest({ ...FORM, full_name: "  ", email: "ada@", website: "not a site", competitors: "x".repeat(1001), company: 42 });
  assert.ok(!result.ok && !result.spam);
  assert.deepEqual(result.fields, {
    full_name: "Required",
    email: "Enter a valid email address",
    company: "Must be text",
    website: "Enter a valid website",
    competitors: "Keep it under 1000 characters",
  });
  assert.match(result.error, /^Please check: full name, company, competitors, email, website\.$/);
  const notObject = validateStudyRequest("hello");
  assert.ok(!notObject.ok && !notObject.spam);
  // Optional fields may be left out entirely.
  assert.ok(validateStudyRequest({ full_name: "A", email: "a@b.co", company: "C", category: "D" }).ok);
});

test("a filled honeypot is flagged as spam before anything else is checked", () => {
  const result = validateStudyRequest({ trap: "http://spam.example" });
  assert.deepEqual(result, { ok: false, spam: true });
});

test("the team email escapes everything the form sent", () => {
  const email = studyRequestEmail({
    ...(validateStudyRequest(FORM) as { request: Parameters<typeof studyRequestEmail>[0] }).request,
    company: 'Acme <script>alert("x")</script>',
    category: "Images\r\nBcc: someone@example.com",
    questions: "Line one\nLine two",
  });
  assert.ok(!email.html.includes("<script>"));
  assert.match(email.html, /Acme &lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.ok(!/[\r\n]/.test(email.subject), "subject must stay on one line");
  assert.match(email.html, /Line one\nLine two/);
  assert.match(studyRequestEmail({ ...FORM, competitors: "", questions: "" } as never).html, /pre-wrap">-<\/div>/);
});

test("an access request needs a name, email and company; website and note are optional", () => {
  const result = validateAccessRequest({
    full_name: " Grace Hopper ",
    email: "grace@example.com",
    company: "Compilers Inc",
    website: "",
    note: "We sell a video API.\r\nCan we see a sample? ",
    category: "ignored: not an access form field",
    trap: "",
  });
  assert.ok(result.ok);
  assert.deepEqual(result.request, {
    full_name: "Grace Hopper",
    email: "grace@example.com",
    company: "Compilers Inc",
    website: "",
    note: "We sell a video API.\nCan we see a sample?",
  });
  assert.ok(validateAccessRequest({ full_name: "A", email: "a@b.co", company: "C" }).ok);

  const bad = validateAccessRequest({ full_name: "", email: "grace", company: "C", website: "nope", note: "x".repeat(2001) });
  assert.ok(!bad.ok && !bad.spam);
  assert.deepEqual(bad.fields, {
    full_name: "Required",
    note: "Keep it under 2000 characters",
    email: "Enter a valid email address",
    website: "Enter a valid website",
  });
  assert.equal(bad.error, "Please check: full name, note, email, website.");
  assert.deepEqual(validateAccessRequest({ trap: "bot" }), { ok: false, spam: true });
});

test("the access request email escapes the form and keeps the subject on one line", () => {
  const email = accessRequestEmail({
    full_name: "Grace\r\nBcc: x@example.com",
    email: "grace@example.com",
    company: "<b>Compilers</b>",
    website: "",
    note: "",
  });
  assert.ok(!/[\r\n]/.test(email.subject));
  assert.ok(!email.html.includes("<b>Compilers</b>"));
  assert.match(email.html, /&lt;b&gt;Compilers&lt;\/b&gt;/);
  assert.match(email.html, /pre-wrap">-<\/div>/);
});

test("the access request email links to the inbox, flags sample reports and states the reply promise", () => {
  const base = { full_name: "Ada Lovelace", email: "ada@example.com", company: "Engines", website: "", note: "" };
  const plain = accessRequestEmail(base, { inboxUrl: "https://app.agentsq.co/admin/clients#access-requests" });
  assert.match(plain.subject, /^Access request: Engines \(Ada Lovelace\)$/);
  assert.match(plain.html, /href="https:\/\/app\.agentsq\.co\/admin\/clients#access-requests"/);
  assert.match(plain.html, /within 3 working days/);
  assert.ok(!plain.html.includes("J-07"), "no stale note about creating accounts by hand");
  assert.ok(!plain.html.includes("Agent Squared"));

  const sample = accessRequestEmail({ ...base, note: "Sample report requested.\n\nVideo API." });
  assert.match(sample.subject, /^Sample report request: /);
  assert.match(sample.html, /asked for a sample report/);
  assert.ok(!sample.html.includes("Open access requests"), "no link without an inbox URL");
});

test("the sample summary carries only aggregates: brand first, then the top five rivals", () => {
  const overview: OverviewMetrics = {
    n_sessions: 158,
    n_questions: 48,
    n_agents: 2,
    n_sites_read: 150,
    pct_reads_not_brand: 0.78,
    brand_first_pct: 0.33,
    brand_seen_pct: 0.72,
    brand_entity_id: "cloudinary",
    brand_name: "Cloudinary",
  };
  const entity = (id: string, role: "brand" | "competitor", first: number, seen: number): EntityVisibility => ({
    entity_id: id,
    name: id,
    role,
    n_first: 0,
    n_seen: 0,
    first_pct: first,
    seen_pct: seen,
    sov_pct: 0,
  });
  const visibility = [
    entity("r1", "competitor", 0.1, 0.5),
    entity("cloudinary", "brand", 0.33, 0.72),
    entity("r2", "competitor", 0.2, 0.4),
    entity("r3", "competitor", 0.05, 0.3),
    entity("r4", "competitor", 0.05, 0.35),
    entity("r5", "competitor", 0.01, 0.1),
    entity("r6", "competitor", 0, 0.05),
  ];
  const summary = buildSampleSummary("cloudinary", overview, visibility, [
    { vertical: "image-api", n_sessions: 80, entities: [entity("cloudinary", "brand", 0.4, 0.8)], brand_rank: 1, label: "Image API" },
    { vertical: "video-api", n_sessions: 78, entities: [], brand_rank: null, label: "Video API" },
  ]);
  assert.deepEqual(summary.leaderboard.map((r) => r.name), ["cloudinary", "r2", "r1", "r4", "r3", "r5"]);
  assert.equal(summary.reads_outside_brand_pct, 0.78);
  assert.deepEqual(summary.verticals, [
    { vertical: "image-api", sessions: 80, brand_first_pct: 0.4, brand_seen_pct: 0.8 },
    { vertical: "video-api", sessions: 78, brand_first_pct: 0, brand_seen_pct: 0 },
  ]);
  assert.deepEqual(Object.keys(summary).sort(), [
    "agents", "brand", "brand_first_pct", "brand_seen_pct", "category", "leaderboard",
    "questions", "reads_outside_brand_pct", "sessions", "sites_read", "verticals",
  ]);
});
