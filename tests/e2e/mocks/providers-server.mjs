// Stateful local fakes for every outbound provider the T-05 executors call:
// GitHub, Airtable, Resend, Slack and Google (OAuth, Sheets, Drive).
// register-fetch.mjs rewrites https://<host>/<path> to
// http://127.0.0.1:<port>/<host>/<path>. Every request is recorded with its
// Authorization header redacted to a fingerprint, so tests can assert what
// was (and was not) sent without storing secrets.
//
//   node tests/e2e/mocks/providers-server.mjs   (port MOCK_PROVIDERS_PORT, default 4012)
//   GET  /__state  -> { requests, github, airtable, emails, slack, google }
//   POST /__config -> { githubRepo, githubToken, airtableTokens, airtableBase, resendKey, slackTokens }
import http from "node:http";
import crypto from "node:crypto";

const port = Number(process.env.MOCK_PROVIDERS_PORT ?? 4012);
const fp = (v) => (v ? `sha256:${crypto.createHash("sha256").update(v).digest("hex").slice(0, 10)}` : null);
const id = (prefix, n = 14) => prefix + crypto.randomBytes(16).toString("hex").slice(0, n);

const config = {
  githubRepo: process.env.MOCK_GH_REPO ?? "",
  githubToken: process.env.MOCK_GH_TOKEN ?? "",
  airtableTokens: (process.env.MOCK_AIRTABLE_TOKENS ?? "").split(",").filter(Boolean),
  airtableBase: process.env.MOCK_AIRTABLE_BASE ?? "",
  resendKey: process.env.MOCK_RESEND_KEY ?? "",
  slackTokens: [],
  googleAccount: process.env.MOCK_GOOGLE_ACCOUNT ?? "",
};
const state = { requests: [], github: { issues: [], dispatches: [] }, airtable: { records: {} }, emails: [], slack: { messages: [] }, google: { spreadsheets: {}, deleted: [] } };
let issueNumber = 0;

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

function handle(host, path, method, auth, body, res) {
  const bearer = auth?.replace(/^Bearer\s+/i, "") ?? "";
  // ---- GitHub
  if (host === "api.github.com") {
    const m = path.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/);
    if (!m) return send(res, 404, { message: "Not Found" });
    const [, repo, rest = ""] = m;
    if (bearer !== config.githubToken) return send(res, 401, { message: "Bad credentials" });
    // A fine-grained token scoped to one repo cannot see any other repo.
    if (repo.toLowerCase() !== config.githubRepo.toLowerCase()) return send(res, 404, { message: "Not Found" });
    if (rest === "" && method === "GET") return send(res, 200, { full_name: repo, has_issues: true });
    if (rest === "/dispatches" && method === "POST") { state.github.dispatches.push({ repo, body }); return send(res, 204); }
    if (rest === "/issues" && method === "POST") {
      const issue = { number: ++issueNumber, repo, title: body.title, labels: body.labels ?? [], state: "open", html_url: `https://github.com/${repo}/issues/${issueNumber}` };
      state.github.issues.push(issue);
      return send(res, 201, issue);
    }
    const im = rest.match(/^\/issues\/(\d+)$/);
    if (im && method === "PATCH") {
      const issue = state.github.issues.find((i) => i.number === Number(im[1]));
      if (!issue) return send(res, 404, { message: "Not Found" });
      Object.assign(issue, body.state ? { state: body.state } : {});
      return send(res, 200, issue);
    }
    return send(res, 404, { message: "Not Found" });
  }
  // ---- Airtable
  if (host === "api.airtable.com") {
    if (!config.airtableTokens.includes(bearer)) return send(res, 401, { error: { type: "AUTHENTICATION_REQUIRED" } });
    if (path === "/v0/meta/whoami") return send(res, 200, { id: "usrMockE2E" });
    const m = path.match(/^\/v0\/([^/]+)\/([^/]+)(?:\/([^/]+))?$/);
    if (!m) return send(res, 404, { error: "NOT_FOUND" });
    const [, base, table, recordId] = m.map((p) => p && decodeURIComponent(p));
    if (base !== config.airtableBase) return send(res, 403, { error: { type: "INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND" } });
    const key = `${base}/${table}`;
    state.airtable.records[key] ??= {};
    if (method === "POST" && !recordId) {
      const created = (body.records ?? []).map((r) => ({ id: id("rec"), fields: r.fields }));
      for (const r of created) state.airtable.records[key][r.id] = r.fields;
      return send(res, 200, { records: created });
    }
    if (method === "DELETE" && recordId) {
      if (!state.airtable.records[key][recordId]) return send(res, 404, { error: "NOT_FOUND" });
      delete state.airtable.records[key][recordId];
      return send(res, 200, { id: recordId, deleted: true });
    }
    return send(res, 404, { error: "NOT_FOUND" });
  }
  // ---- Resend
  if (host === "api.resend.com" && path === "/emails") {
    if (bearer !== config.resendKey) return send(res, 401, { message: "API key is invalid" });
    const email = { id: id("em_"), to: body.to, subject: body.subject };
    state.emails.push(email);
    return send(res, 200, { id: email.id });
  }
  // ---- Slack
  if (host === "slack.com") {
    if (path === "/api/oauth.v2.access") {
      const token = id("xoxb-mock-", 24);
      config.slackTokens.push(token);
      return send(res, 200, { ok: true, access_token: token, team: { name: "AgentSq E2E Workspace" } });
    }
    if (!config.slackTokens.includes(bearer)) return send(res, 200, { ok: false, error: "invalid_auth" });
    if (path === "/api/auth.test") return send(res, 200, { ok: true, team: "AgentSq E2E Workspace" });
    if (path === "/api/chat.postMessage") {
      const ts = `${Date.now() / 1000}`;
      state.slack.messages.push({ channel: body.channel, text: body.text, ts });
      return send(res, 200, { ok: true, channel: body.channel, ts });
    }
    return send(res, 200, { ok: false, error: "unknown_method" });
  }
  // ---- Google
  if (host === "oauth2.googleapis.com") {
    if (path === "/token") return send(res, 200, { access_token: id("ya29.mock-", 30), refresh_token: id("1//mock-", 30), expires_in: 3600, workspace_name: config.googleAccount || undefined });
    if (path === "/tokeninfo") return send(res, 200, { scope: "https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file", email: config.googleAccount });
  }
  if (host === "sheets.googleapis.com") {
    if (path === "/v4/spreadsheets" && method === "POST") {
      const sid = id("sheet-", 20);
      state.google.spreadsheets[sid] = { title: body?.properties?.title ?? null, rows: 0 };
      return send(res, 200, { spreadsheetId: sid, spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${sid}` });
    }
    const am = path.match(/^\/v4\/spreadsheets\/([^/]+)\/values\//);
    if (am && state.google.spreadsheets[am[1]]) { state.google.spreadsheets[am[1]].rows += body?.values?.length ?? 0; return send(res, 200, {}); }
  }
  if (host === "www.googleapis.com") {
    const dm = path.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if (dm && method === "DELETE") {
      const sid = decodeURIComponent(dm[1]);
      if (!state.google.spreadsheets[sid]) return send(res, 404, {});
      delete state.google.spreadsheets[sid];
      state.google.deleted.push(sid);
      return send(res, 204);
    }
  }
  return send(res, 404, { error: `mock has no route for ${method} ${host}${path}` });
}

http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/__state") return send(res, 200, state);
    if (url.pathname === "/__config" && req.method === "POST") {
      Object.assign(config, JSON.parse(raw || "{}"));
      return send(res, 200, { ok: true });
    }
    const [, host, ...rest] = url.pathname.split("/");
    const path = "/" + rest.join("/");
    let body = {};
    const type = req.headers["content-type"] ?? "";
    try {
      body = JSON.parse(raw || "{}");
    } catch {
      body = type.includes("json") ? {} : Object.fromEntries(new URLSearchParams(raw));
    }
    state.requests.push({ at: new Date().toISOString(), host, method: req.method, path, query: url.search, auth: fp(req.headers.authorization?.replace(/^Bearer\s+/i, "")) });
    handle(host, path, req.method, req.headers.authorization, body, res);
  });
}).listen(port, "127.0.0.1", () => console.log(`mock providers listening on ${port}`));
