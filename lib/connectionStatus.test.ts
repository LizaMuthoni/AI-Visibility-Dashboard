import assert from "node:assert/strict";
import test from "node:test";
import { brokenConnectionsEmail, fromCredentialCheck, fromIssuedTokens, newlyBroken, PLATFORM_CATEGORY, type ConnectionCheck } from "./connectionStatus";

test("credential checks map to connected, expired or failing", () => {
  assert.equal(fromCredentialCheck({ status: "pass", message: "ok" }).state, "connected");
  assert.equal(fromCredentialCheck({ status: "warn", message: "valid, scope unproven" }).state, "connected");
  assert.equal(fromCredentialCheck({ status: "fail", message: "Slack credential check failed: invalid_auth" }).state, "expired");
  assert.equal(fromCredentialCheck({ status: "fail", message: "Airtable rejected the credential." }).state, "expired");
  assert.equal(fromCredentialCheck({ status: "fail", message: "Choose a Slack channel before sending alerts." }).state, "failing");
});

test("issued tokens: none, live, or all expired", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  assert.equal(fromIssuedTokens([], "mcp", now).state, "not_set_up");
  assert.equal(fromIssuedTokens([{ provider: "mcp", expires_at: "2026-11-01T00:00:00Z", revoked_at: "2026-10-01T00:00:00Z" }], "mcp", now).state, "not_set_up");
  const live = fromIssuedTokens(
    [
      { provider: "mcp", expires_at: "2026-11-01T00:00:00Z", revoked_at: null },
      { provider: "mcp", expires_at: "2027-01-01T00:00:00Z", revoked_at: null },
    ],
    "mcp",
    now
  );
  assert.deepEqual(live, { state: "connected", message: "Token valid until 2027-01-01." });
  assert.deepEqual(fromIssuedTokens([{ provider: "vscode", expires_at: "2026-12-01T00:00:00Z", revoked_at: null }], "vscode", now), {
    state: "expired",
    message: "Every token has expired; the last one on 2026-12-01.",
  });
});

const check = (provider: string, state: ConnectionCheck["state"], category = "acme"): ConnectionCheck => ({ category, provider, state, message: "m", checked_at: "2026-12-09T00:00:00Z" });

test("the team hears about a connection only when it stops working", () => {
  const previous = [check("slack", "connected"), check("airtable", "failing"), check("own_llm", "not_set_up")];
  const current = [check("slack", "failing"), check("airtable", "failing"), check("own_llm", "not_set_up"), check("google_sheets", "expired")];
  assert.deepEqual(
    newlyBroken(previous, current).map((c) => c.provider),
    ["slack", "google_sheets"]
  );
});

test("the alert names the client, the tool and the state, and links to Monitoring", () => {
  const email = brokenConnectionsEmail([check("slack", "failing"), check("github", "expired", PLATFORM_CATEGORY)], "https://app.agentsq.co/admin/monitoring?tab=connections");
  assert.equal(email.subject, "AgentSq: 2 connections stopped working");
  assert.match(email.html, /<strong>acme<\/strong>: Slack is failing/);
  assert.match(email.html, /<strong>AgentSq<\/strong>: AgentSq GitHub/);
  assert.match(email.html, /tab=connections/);
});
