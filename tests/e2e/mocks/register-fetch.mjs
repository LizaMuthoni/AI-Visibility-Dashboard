// Preloaded into the `next dev` process (NODE_OPTIONS=--import ...) so the
// app's hard-coded provider URLs reach the local fakes in
// providers-server.mjs. Fails closed: any other non-local host is blocked
// and logged instead of being contacted. Test infrastructure only - no
// application code is changed.
import fs from "node:fs";

const port = process.env.MOCK_PROVIDERS_PORT ?? "4012";
const blockedLog = process.env.MOCK_BLOCKED_LOG;
const MOCKED = new Set([
  "api.github.com", "api.airtable.com", "api.resend.com", "slack.com",
  "oauth2.googleapis.com", "sheets.googleapis.com", "www.googleapis.com",
]);
const LOCAL = new Set(["127.0.0.1", "localhost", "::1", "[::1]", "0.0.0.0"]);
const realFetch = globalThis.fetch;

globalThis.fetch = async function mockedFetch(input, init) {
  const req = input instanceof Request ? input : null;
  const url = new URL(req ? req.url : String(input));
  if (LOCAL.has(url.hostname)) return realFetch(input, init);
  if (MOCKED.has(url.hostname)) {
    const target = `http://127.0.0.1:${port}/${url.hostname}${url.pathname}${url.search}`;
    if (req) return realFetch(new Request(target, req), init);
    return realFetch(target, init);
  }
  const line = `${new Date().toISOString()} BLOCKED ${url.protocol}//${url.hostname}${url.pathname}\n`;
  if (blockedLog) fs.appendFileSync(blockedLog, line);
  throw new TypeError(`e2e mock: outbound request to ${url.hostname} blocked`);
};
