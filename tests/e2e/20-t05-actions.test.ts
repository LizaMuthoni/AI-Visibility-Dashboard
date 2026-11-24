// Part B - T-05 approvals, scoped credentials, checks and rollback.
// Steps share state and must run in order. B1 restarts the app to switch
// INTEGRATION_ENCRYPTION_KEY on; everything after B1 runs encrypted.
//
//   E2E_ENV_FILE=.env.e2e-local node --import tsx --test --test-concurrency=1 tests/e2e/20-t05-actions.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { assertStaging, E2E_TAG, env, isMockMode, ROOT } from "./lib/env";
import { AppClient } from "./lib/http";
import { recordCreated } from "./lib/cleanup";
import { stagingAdmin } from "./lib/supabaseAdmin";
import { ARTIFACT_DIR } from "./lib/secrets";
import { evidence, providerState, psql, psqlFile, services, sh } from "./lib/tools";
import { hashIssuedToken } from "../../lib/secretCrypto";

const CAT = env("E2E_CATEGORY");
const OTHER = env("E2E_OTHER_CATEGORY");
const ENC_PREFIX = "asqenc:v1:";
const s: Record<string, any> = {};
const supabase = () => stagingAdmin();

async function logins() {
  s.c1 = await AppClient.login("client1", env("E2E_CLIENT1_EMAIL"), env("E2E_CLIENT1_PASSWORD"));
  s.c2 = await AppClient.login("client2", env("E2E_CLIENT2_EMAIL"), env("E2E_CLIENT2_PASSWORD"));
  s.other = await AppClient.login("other", env("E2E_OTHER_CLIENT_EMAIL"), env("E2E_OTHER_CLIENT_PASSWORD"));
  s.admin = await AppClient.login("admin", env("E2E_ADMIN_EMAIL"), env("E2E_ADMIN_PASSWORD"));
}

const decide = (c: AppClient, id: string, decision: "approve" | "reject", note = `${E2E_TAG}: ${decision}`) =>
  c.request("PATCH", `/api/actions/${id}/decision`, { category: CAT, decision, note });
const rollback = (c: AppClient, id: string, extra: Record<string, unknown> = {}) =>
  c.post(`/api/actions/${id}/rollback`, { category: CAT, ...extra });
const requestAction = (c: AppClient, body: Record<string, unknown>) => c.post("/api/actions", { category: CAT, ...body });

async function auditEvents(actionId: string): Promise<string[]> {
  const { data } = await supabase().from("action_audit_events").select("event_type, occurred_at, id").eq("action_id", actionId).order("id");
  return (data ?? []).map((e) => e.event_type as string);
}

async function integrationRow(provider: string) {
  const { data } = await supabase().from("integrations").select("access_token, refresh_token, account_label, config_json").eq("category", CAT).eq("provider", provider).maybeSingle();
  return data as { access_token: string; refresh_token: string | null; account_label: string | null; config_json: string | null } | null;
}

function track(id: string, scenario: string, keep = false) {
  recordCreated({ kind: "action_request", id, scenario, keepAsEvidence: keep });
}

/** Approves an export request as client 2 and returns the final row. */
async function approveAsClient2(id: string) {
  const res = await decide(s.c2, id, "approve");
  return res;
}

test("staging guard + reset approval policy + logins", async () => {
  assertStaging();
  assert.ok(isMockMode() || !/agentsq\.co/.test(env("APP_URL")), "never run against the production app");
  await supabase().from("approval_policies").delete().eq("category", CAT);
  await logins();
});

// ---------------------------------------------------------------- B0
test("B0 existing node:test unit tests pass", () => {
  const { out } = sh("npm", ["run", "-s", "test:actions"], { label: "npm test:actions" });
  evidence("B0", { pass: Number(out.match(/(?:ℹ|#) pass (\d+)/)?.[1]), fail: Number(out.match(/(?:ℹ|#) fail (\d+)/)?.[1]) });
  assert.match(out, /(?:ℹ|#) fail 0\b/);
});

// ---------------------------------------------------------------- B1
test("B1a key unset: integrations stored plaintext, exports work, no secret in warnings", async () => {
  services("restart-app");
  await logins();
  const air = await s.c1.post("/api/fixes/airtable", { category: CAT, apiKey: env("E2E_AIRTABLE_PAT"), baseId: env("E2E_AIRTABLE_BASE_ID") });
  const google = await s.c1.request("GET", `/api/integrations/google_sheets/callback?code=${E2E_TAG}&state=${Buffer.from(CAT).toString("base64url")}`);
  // Simulate a pre-T-05 MCP connection: plaintext token in integrations.
  s.legacyMcpToken = `asq_${"e2e".padEnd(48, "0")}${Date.now().toString(16)}`;
  await supabase().from("integrations").upsert({ category: CAT, provider: "mcp", access_token: s.legacyMcpToken, connected_at: new Date().toISOString() }, { onConflict: "category,provider" });

  const airRow = await integrationRow("airtable");
  const googleRow = await integrationRow("google_sheets");
  const exp = await s.c1.post("/api/export/sheets", { category: CAT });
  const id = exp.body.request?.id;
  if (id) track(id, "B1");
  const approved = id ? await approveAsClient2(id) : null;
  const sheetId = approved?.body.request?.external_reference?.spreadsheet_id;
  const rolled = id ? await rollback(s.c1, id) : null;
  const log = fs.readFileSync(path.join(ARTIFACT_DIR, "logs", "next-dev.log"), "utf-8");
  const warnings = log.split("\n").filter((l) => /INTEGRATION_ENCRYPTION_KEY|encrypt/i.test(l));
  evidence("B1a", {
    airtable_connect: air.status, google_callback: google.status, google_redirect_connected: /connected=google_sheets/.test(google.text + JSON.stringify(google.body)),
    airtable_stored_plaintext: airRow?.access_token === env("E2E_AIRTABLE_PAT"),
    google_stored_plaintext: !!googleRow && !googleRow.access_token.startsWith(ENC_PREFIX),
    export_request: exp.status, export_state_after_approval: approved?.body.request?.state, spreadsheet_id: sheetId,
    rollback_state: rolled?.body.request?.state, encryption_warning_lines: warnings.length,
  });
  assert.equal(air.status, 200);
  assert.ok(googleRow, "Google connection saved via OAuth callback");
  assert.equal(airRow?.access_token, env("E2E_AIRTABLE_PAT"), "staged rollout: plaintext while key unset");
  assert.ok(!googleRow!.access_token.startsWith(ENC_PREFIX));
  assert.equal(exp.status, 202, `sheets export: ${exp.body.error ?? ""}`);
  assert.equal(approved?.body.request?.state, "succeeded", String(approved?.body.error ?? ""));
  assert.equal(rolled?.body.request?.state, "rolled_back");
  assert.ok(warnings.length > 0, "a staged-rollout warning is logged while the key is unset");
  for (const line of warnings) for (const secret of [env("E2E_AIRTABLE_PAT"), env("SUPABASE_SERVICE_ROLE_KEY")]) assert.ok(!line.includes(secret), "warning leaks a secret");
});

test("B1b set key, migration twice, rows hold ciphertext, exports still work", async () => {
  const tokensBefore = Number(psql("select count(*) from issued_tokens"));
  psqlFile(path.join(ROOT, "db", "supabase-migration.sql"));
  const afterFirst = Number(psql("select count(*) from issued_tokens"));
  psqlFile(path.join(ROOT, "db", "supabase-migration.sql"));
  const afterSecond = Number(psql("select count(*) from issued_tokens"));
  const legacyHash = await hashIssuedToken(s.legacyMcpToken);
  const migrated = Number(psql(`select count(*) from issued_tokens where token_hash = '${legacyHash}'`));
  const mcpRow = await supabase().from("integrations").select("access_token").eq("category", CAT).eq("provider", "mcp").maybeSingle();

  services("restart-app", "--encrypted");
  await logins();
  const legacyStillWorks = await AppClient.withBearer("legacy-mcp", s.legacyMcpToken).post("/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_visibility_overview", arguments: {} } });

  const results: Record<string, any> = {};
  for (const [kind, route] of [["sheets", "/api/export/sheets"], ["airtable", "/api/export/airtable"]] as const) {
    const req = await s.c1.post(route, { category: CAT });
    const id = req.body.request?.id;
    if (id) track(id, "B1");
    const ok = id ? await approveAsClient2(id) : null;
    const rb = id ? await rollback(s.c1, id) : null;
    results[kind] = { request: req.status, state: ok?.body.request?.state, error: ok?.body.error, rollback: rb?.body.request?.state };
  }
  const airRow = await integrationRow("airtable");
  const googleRow = await integrationRow("google_sheets");
  evidence("B1b", {
    issued_tokens: { before: tokensBefore, after_first_migration: afterFirst, after_second_migration: afterSecond },
    legacy_mcp_token_hashed: migrated === 1, legacy_plaintext_cleared: mcpRow.data?.access_token === "",
    legacy_token_status_after_migration: legacyStillWorks.status,
    airtable_ciphertext: airRow?.access_token.startsWith(ENC_PREFIX), google_access_ciphertext: googleRow?.access_token.startsWith(ENC_PREFIX),
    google_refresh_ciphertext: googleRow?.refresh_token?.startsWith(ENC_PREFIX) ?? null, exports: results,
  });
  assert.equal(afterFirst, tokensBefore + 1, "first migration hashes the legacy MCP token");
  assert.equal(afterSecond, afterFirst, "second migration is a no-op");
  assert.equal(mcpRow.data?.access_token, "", "legacy plaintext cleared");
  assert.equal(legacyStillWorks.status, 200, "original connection still usable after migration");
  assert.ok(airRow?.access_token.startsWith(ENC_PREFIX), "Airtable row encrypted after read");
  assert.ok(googleRow?.access_token.startsWith(ENC_PREFIX), "Google access token encrypted");
  assert.ok(googleRow?.refresh_token?.startsWith(ENC_PREFIX), "Google refresh token encrypted");
  for (const [kind, r] of Object.entries(results)) {
    assert.equal(r.state, "succeeded", `${kind} export with encryption: ${r.error ?? ""}`);
    assert.equal(r.rollback, "rolled_back", `${kind} rollback`);
  }
});

// ---------------------------------------------------------------- B2
test("B2 issued MCP tokens: shown once, hash-only, usable, revocable, expiry enforced", async () => {
  const mcp = (token: string) => AppClient.withBearer("mcp", token).post("/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_visibility_overview", arguments: {} } });
  const issued = await s.c1.post("/api/integrations/mcp/token", { category: CAT });
  const token = issued.body.token as string;
  recordCreated({ kind: "issued_token", id: issued.body.id, scenario: "B2" });
  const listing = await s.c1.get(`/api/integrations/tokens?category=${CAT}`);
  const integrations = await s.c1.get(`/api/integrations?category=${CAT}`);
  const { data: row } = await supabase().from("issued_tokens").select("*").eq("id", issued.body.id).single();
  const plaintextAnywhere = Number(psql(`select count(*) from issued_tokens where token_hash = '${token}'`)) +
    Number(psql(`select count(*) from integrations where access_token = '${token}'`));
  const use = await mcp(token);
  const revoke = await s.c1.del("/api/integrations/tokens", { category: CAT, tokenId: issued.body.id });
  const afterRevoke = await mcp(token);

  const second = await s.c1.post("/api/integrations/mcp/token", { category: CAT });
  recordCreated({ kind: "issued_token", id: second.body.id, scenario: "B2" });
  await supabase().from("issued_tokens").update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", second.body.id);
  const expired = await mcp(second.body.token);

  evidence("B2", {
    issue_status: issued.status, token_prefix: token?.slice(0, 4), stored_hash_matches: row?.token_hash === (await hashIssuedToken(token)),
    listing_exposes_token_or_hash: /token_hash|asq_[0-9a-f]{8}/.test(listing.text) || listing.text.includes(token),
    integrations_exposes_token: integrations.text.includes(token), plaintext_rows: plaintextAnywhere,
    mcp_call: use.status, revoke: revoke.status, after_revoke: afterRevoke.status, expired: expired.status,
  });
  assert.equal(issued.status, 200);
  assert.match(token, /^asq_[0-9a-f]{48}$/);
  assert.equal(row.token_hash, await hashIssuedToken(token), "only the SHA-256 is stored");
  assert.equal(plaintextAnywhere, 0);
  assert.ok(!listing.text.includes(token) && !/token_hash/.test(listing.text), "token list shows metadata only");
  assert.ok(!integrations.text.includes(token));
  assert.equal(use.status, 200);
  assert.equal(revoke.status, 200);
  assert.equal(afterRevoke.status, 401, "revoked token rejected");
  assert.equal(expired.status, 401, "expired token rejected");
  s.mcpToken = (await s.c1.post("/api/integrations/mcp/token", { category: CAT })).body.token;
});

// ---------------------------------------------------------------- B3
test("B3 Airtable export: pending with checks, no self-approval, approved by client 2, audited", async () => {
  const before = Object.keys((await providerState()).airtable.records[`${env("E2E_AIRTABLE_BASE_ID")}/Agent Squared Report`] ?? {}).length;
  const req = await s.c1.post("/api/export/airtable", { category: CAT });
  const id = req.body.request?.id as string;
  track(id, "B3", true);
  const pendingWrites = Object.keys((await providerState()).airtable.records[`${env("E2E_AIRTABLE_BASE_ID")}/Agent Squared Report`] ?? {}).length;
  const self = await decide(s.c1, id, "approve");
  const ok = await approveAsClient2(id);
  const ref = ok.body.request?.external_reference ?? {};
  const inBase = Object.keys((await providerState()).airtable.records[`${env("E2E_AIRTABLE_BASE_ID")}/Agent Squared Report`] ?? {});
  const events = await auditEvents(id);
  s.b3 = { id, recordIds: ref.record_ids ?? [] };
  evidence("B3", {
    request_status: req.status, request_id: id, state_on_request: req.body.request?.state,
    checks: (req.body.request?.pre_checks ?? []).map((c: any) => `${c.name}:${c.status}`),
    writes_while_pending: pendingWrites - before, self_approval: { status: self.status, error: self.body.error },
    approval: { status: ok.status, state: ok.body.request?.state, approver_role: ok.body.request?.approver_role },
    record_ids_on_request: ref.record_ids?.length, records_in_base: inBase.length, audit_events: events,
  });
  assert.equal(req.status, 202);
  assert.equal(req.body.request.state, "requested");
  assert.ok(req.body.request.pre_checks.length >= 4, "check results recorded");
  assert.equal(pendingWrites - before, 0, "nothing written while pending");
  assert.notEqual(self.status, 200, "requester cannot self-approve");
  assert.match(self.body.error ?? "", /not permitted/);
  assert.equal(ok.body.request?.state, "succeeded", String(ok.body.error ?? ""));
  assert.ok(ref.record_ids?.length > 0);
  assert.ok(ref.record_ids.every((r: string) => inBase.includes(r)), "record IDs on the request exist in the base");
  for (const e of ["requested", "checks_completed", "approved", "execution_checks_completed", "execution_started", "execution_succeeded"]) {
    assert.ok(events.includes(e), `audit event ${e}`);
  }
});

// ---------------------------------------------------------------- B6 (duplicates while B3 export is live)
test("B6a a new export after an earlier one succeeded is allowed (exports are repeatable)", async () => {
  const again = await s.c1.post("/api/export/airtable", { category: CAT });
  const id = again.body.request?.id;
  if (id) track(id, "B6");
  const idem = (again.body.request?.pre_checks ?? []).find((c: any) => c.name === "idempotency");
  const reject = id ? await decide(s.c2, id, "reject") : null;
  evidence("B6a", { http_status: again.status, state: again.body.request?.state, idempotency_check: idem, cleanup_reject: reject?.body.request?.state ?? null });
  assert.equal(again.status, 202, String(again.body.error ?? ""));
  assert.equal(again.body.request?.state, "requested");
  assert.equal(idem?.status, "pass");
});

// ---------------------------------------------------------------- B7
test("B7a Airtable rollback removes exactly the created records and is audited", async () => {
  const rb = await rollback(s.c1, s.b3.id);
  const remaining = Object.keys((await providerState()).airtable.records[`${env("E2E_AIRTABLE_BASE_ID")}/Agent Squared Report`] ?? {});
  const events = await auditEvents(s.b3.id);
  evidence("B7a", { status: rb.status, state: rb.body.request?.state, deleted: rb.body.request?.execution_result?.rollback, remaining_created_records: s.b3.recordIds.filter((r: string) => remaining.includes(r)).length, audit_events: events });
  assert.equal(rb.body.request?.state, "rolled_back", String(rb.body.error ?? ""));
  assert.equal(s.b3.recordIds.filter((r: string) => remaining.includes(r)).length, 0);
  assert.ok(events.includes("rollback_started") && events.includes("rollback_succeeded"));
});

test("B6b two identical requests submitted back to back", async () => {
  const a = await s.c1.post("/api/export/airtable", { category: CAT });
  const b = await s.c1.post("/api/export/airtable", { category: CAT });
  for (const r of [a, b]) if (r.body.request?.id) track(r.body.request.id, "B6");
  const approveA = await approveAsClient2(a.body.request.id);
  const approveB = b.body.request?.state === "requested" ? await approveAsClient2(b.body.request.id) : null;
  const created = approveA.body.request?.external_reference?.record_ids?.length ?? 0;
  if (approveA.body.request?.state === "succeeded") await rollback(s.c1, a.body.request.id);
  evidence("B6b", {
    first: { id: a.body.request?.id, state: a.body.request?.state }, second: { id: b.body.request?.id, state_on_request: b.body.request?.state,
      idempotency_on_request: (b.body.request?.pre_checks ?? []).find((c: any) => c.name === "idempotency")?.status },
    first_after_approval: approveA.body.request?.state, second_after_approval: approveB?.body.request?.state ?? null,
    second_approval_response: approveB ? { status: approveB.status, error: approveB.body.error ?? null } : null,
    second_execution_checks: (approveB?.body.request?.pre_checks ?? []).filter((c: any) => c.name === "execution_idempotency").map((c: any) => c.status),
    records_created_by_first: created,
  });
  const idemB = (b.body.checks ?? b.body.request?.pre_checks ?? []).find((c: any) => c.name === "idempotency");
  assert.equal(b.status, 422, "blocked duplicate answers 422, not 500");
  assert.equal(idemB?.status, "fail", "response carries the failed idempotency check");
  assert.equal(approveA.body.request?.state, "succeeded");
  assert.notEqual(approveB?.body.request?.state ?? b.body.request?.state, "succeeded", "the duplicate must never execute");
  assert.equal(b.body.request?.state === "requested", false, "duplicate should be caught at request time, not left in the approval queue");
});

test("B6c invalid Airtable token: credential check fails and blocks execution", async () => {
  const writesBefore = (await providerState()).requests.filter((r: any) => r.host === "api.airtable.com" && r.method === "POST").length;
  await s.c1.post("/api/fixes/airtable", { category: CAT, apiKey: `patINVALIDE2E0000.${"0".repeat(64)}`, baseId: env("E2E_AIRTABLE_BASE_ID") });
  const req = await requestAction(s.c1, { actionType: "airtable_export", payload: {}, fixTitle: `${E2E_TAG} B6 invalid token` });
  if (req.body.request?.id) track(req.body.request.id, "B6");
  const writesAfter = (await providerState()).requests.filter((r: any) => r.host === "api.airtable.com" && r.method === "POST").length;
  const cred = (req.body.request?.pre_checks ?? []).find((c: any) => c.name === "credential_scope");
  await s.c1.post("/api/fixes/airtable", { category: CAT, apiKey: env("E2E_AIRTABLE_PAT"), baseId: env("E2E_AIRTABLE_BASE_ID") });
  evidence("B6c", { status: req.status, state: req.body.request?.state, credential_check: cred, record_writes: writesAfter - writesBefore });
  assert.equal(cred?.status, "fail");
  assert.equal(req.body.request?.state, "failed", "blocked before approval");
  assert.equal(writesAfter - writesBefore, 0);
});

// ---------------------------------------------------------------- B4
test("B4a admin cannot approve a client action by default; admin reject works", async () => {
  const r1 = await requestAction(s.c1, { actionType: "google_sheets_export", payload: {}, fixTitle: `${E2E_TAG} B4 admin approve` });
  const r2 = await requestAction(s.c1, { actionType: "google_sheets_export", payload: {}, fixTitle: `${E2E_TAG} B4 admin reject` });
  for (const r of [r1, r2]) track(r.body.request.id, "B4");
  const approve = await decide(s.admin, r1.body.request.id, "approve");
  const reject = await decide(s.admin, r2.body.request.id, "reject");
  evidence("B4a", { admin_approve: { status: approve.status, error: approve.body.error }, admin_reject: { status: reject.status, state: reject.body.request?.state, error: reject.body.error } });
  s.b4pending = r1.body.request.id;
  assert.notEqual(approve.status, 200);
  assert.equal(reject.status, 200, `admin reject: ${reject.body.error ?? ""}`);
  assert.equal(reject.body.request?.state, "rejected");
});

test("B4b with client-enabled delegation, admin approval works", async () => {
  const adminPolicy = await s.admin.put("/api/actions/policy", { category: CAT, require_approval: ["google_sheets_export", "airtable_export", "slack_message"], approver_roles: ["client", "admin"], allow_self_approval: false });
  const clientDelegates = await s.c1.put("/api/actions/policy", { category: CAT, delegated_roles: ["admin"] });
  const approve = await decide(s.admin, s.b4pending, "approve");
  if (approve.body.request?.state === "succeeded") await rollback(s.c1, s.b4pending);
  evidence("B4b", { admin_policy: adminPolicy.status, client_delegation: { status: clientDelegates.status, policy: clientDelegates.body.policy }, admin_approve: { status: approve.status, state: approve.body.request?.state, approver_role: approve.body.request?.approver_role } });
  assert.equal(clientDelegates.status, 200);
  assert.equal(approve.body.request?.state, "succeeded", String(approve.body.error ?? ""));
  assert.equal(approve.body.request?.approver_role, "admin");
});

test("B4c admin-enabled delegation requires a reference and notifies the client", async () => {
  await s.c1.put("/api/actions/policy", { category: CAT, delegated_roles: [] });
  const emailsBefore = (await providerState()).emails.length;
  const noRef = await s.admin.put("/api/actions/policy", { category: CAT, require_approval: ["google_sheets_export", "airtable_export", "slack_message"], approver_roles: ["client", "admin"], delegated_roles: ["admin"] });
  const withRef = await s.admin.put("/api/actions/policy", { category: CAT, require_approval: ["google_sheets_export", "airtable_export", "slack_message"], approver_roles: ["client", "admin"], delegated_roles: ["admin"], reference: `${E2E_TAG} ticket 1` });
  const policy = await s.c1.get(`/api/actions/policy?category=${CAT}`);
  const emails = (await providerState()).emails.slice(emailsBefore);
  evidence("B4c", { without_reference: { status: noRef.status, delegated_roles: noRef.body.policy?.delegated_roles }, with_reference: { status: withRef.status, delegated_roles: withRef.body.policy?.delegated_roles }, stored_policy: policy.body.policy, client_notifications: emails.length });
  await supabase().from("approval_policies").delete().eq("category", CAT);
  assert.notEqual(noRef.status, 200, "admin delegation without a reference must be refused");
  assert.deepEqual(withRef.body.policy?.delegated_roles, ["admin"], "admin can enable delegation with a reference");
  assert.ok(emails.length > 0, "client is notified");
});

test("B4d admin policy update that omits require_approval does not silently disable approvals", async () => {
  const res = await s.admin.put("/api/actions/policy", { category: CAT, approver_roles: ["client"] });
  const stored = res.body.policy;
  evidence("B4d", { status: res.status, require_approval_after: stored?.require_approval });
  await supabase().from("approval_policies").delete().eq("category", CAT);
  assert.ok(stored?.require_approval?.length > 0, "partial update wiped require_approval");
});

// ---------------------------------------------------------------- B5
test("B5 other category cannot list, approve or roll back Cloudinary requests", async () => {
  const pending = await requestAction(s.c1, { actionType: "google_sheets_export", payload: {}, fixTitle: `${E2E_TAG} B5 isolation` });
  const id = pending.body.request.id;
  track(id, "B5");
  const list = await s.other.get(`/api/actions?category=${CAT}`);
  const auditList = await s.other.get(`/api/actions/audit?category=${CAT}`);
  const approve = await s.other.request("PATCH", `/api/actions/${id}/decision`, { category: CAT, decision: "approve", note: "x" });
  const rb = await s.other.post(`/api/actions/${s.b3.id}/rollback`, { category: CAT });
  const policy = await s.other.put("/api/actions/policy", { category: CAT, delegated_roles: ["admin"] });
  const { data: row } = await supabase().from("action_requests").select("state").eq("id", id).single();
  const { data: ownPolicy } = await supabase().from("approval_policies").select("category").eq("category", OTHER);
  if (ownPolicy?.length) await supabase().from("approval_policies").delete().eq("category", OTHER);
  await decide(s.c2, id, "reject");
  const leaked = (list.body.requests ?? []).filter((r: any) => r.category === CAT).length + (auditList.body.events ?? []).filter((e: any) => e.category === CAT).length;
  evidence("B5", { list_status: list.status, cloudinary_rows_visible: leaked, approve: { status: approve.status, error: approve.body.error }, rollback: { status: rb.status, error: rb.body.error }, policy_put_wrote_to: ownPolicy?.length ? OTHER : "nothing", state_after: row?.state });
  assert.equal(leaked, 0, "no Cloudinary requests or audit events visible");
  assert.notEqual(approve.status, 200);
  assert.notEqual(rb.status, 200);
  assert.equal(row?.state, "requested", "request untouched by the other client");
});

// ---------------------------------------------------------------- B7b / B8
test("B7b + B8a GitHub issue: no approval needed, audited, rolled back by closing", async () => {
  // A fresh title each run: a second request for the same fix returns the
  // issue already created (duplicate protection, T-04), which would skip the
  // create-and-roll-back path this test checks.
  const res = await s.c1.post("/api/fixes/issue", { category: CAT, title: `${E2E_TAG} B7 issue ${Date.now()}`, body: "Created by the P-01/T-05 e2e suite." });
  const id = res.body.request?.id;
  track(id, "B7");
  const issue = (await providerState()).github.issues.find((i: any) => res.body.url?.endsWith(`/issues/${i.number}`));
  const events = await auditEvents(id);
  const rb = await rollback(s.c1, id);
  const closed = (await providerState()).github.issues.find((i: any) => i.number === issue?.number);
  recordCreated({ kind: "github_issue", id: String(issue?.number), scenario: "B7", keepAsEvidence: true });
  evidence("B7b", { status: res.status, url: res.body.url, repo: issue?.repo, labels: issue?.labels, audit: events, rollback_state: rb.body.request?.state, issue_state_after: closed?.state });
  assert.equal(res.status, 200, String(res.body.error ?? ""));
  assert.equal(issue?.repo, env("GH_REPO"));
  assert.ok(events.includes("approved_automatically") && events.includes("execution_succeeded"), "internal action logged");
  assert.equal(rb.body.request?.state, "rolled_back");
  assert.equal(closed?.state, "closed");
});

test("B8b request-help email runs without approval and is logged", async () => {
  const before = (await providerState()).emails.length;
  // A fresh title each run: an identical request within 15 minutes returns the
  // existing one (duplicate protection, T-04) and sends no email.
  const res = await s.c1.post("/api/fixes/request-help", { category: CAT, fixTitle: `${E2E_TAG} B8 help ${Date.now()}`, message: "e2e-test help request", urgency: "low" });
  const id = res.body.request?.id;
  track(id, "B8");
  if (res.body.activationRequestId) recordCreated({ kind: "other", id: `activation_requests:${res.body.activationRequestId}`, scenario: "B8" });
  const emails = (await providerState()).emails.slice(before);
  const events = id ? await auditEvents(id) : [];
  evidence("B8b", { status: res.status, state: res.body.request?.state, emails_sent: emails.length, subject: emails[0]?.subject, audit: events });
  assert.equal(res.status, 200, String(res.body.error ?? ""));
  assert.equal(emails.length, 1);
  assert.ok(events.includes("execution_succeeded"));
});

test("B8c an issue aimed at a repo outside GH_REPO never reaches that repo", async () => {
  const foreign = env("E2E_FOREIGN_REPO");
  const viaRoute = await s.c1.post("/api/fixes/issue", { category: CAT, title: `${E2E_TAG} B8 foreign`, body: "x", repo: foreign });
  const viaActions = await requestAction(s.c1, { actionType: "github_issue", fixTitle: `${E2E_TAG} B8 foreign actions`, payload: { title: `${E2E_TAG} foreign`, body: "x", repo: foreign } });
  for (const r of [viaRoute, viaActions]) if (r.body.request?.id) track(r.body.request.id, "B8");
  const state = await providerState();
  const hitForeign = state.requests.filter((r: any) => r.host === "api.github.com" && r.path.toLowerCase().includes(foreign.toLowerCase()));
  const created = state.github.issues.filter((i: any) => i.title.includes("B8 foreign") || i.title.includes(`${E2E_TAG} foreign`));
  for (const r of [viaRoute, viaActions]) if (r.body.request?.state === "succeeded") await rollback(s.c1, r.body.request.id);
  evidence("B8c", { via_route: { status: viaRoute.status, url: viaRoute.body.url }, via_actions: { status: viaActions.status, state: viaActions.body.request?.state, url: viaActions.body.request?.external_reference?.url }, requests_to_foreign_repo: hitForeign.length, issues_created_in: created.map((i: any) => i.repo) });
  assert.equal(viaRoute.status, 400, "the fix issue route refuses a repo field");
  assert.equal(hitForeign.length, 0, "no call ever targets the foreign repo");
  assert.ok(created.every((i: any) => i.repo === env("GH_REPO")));
  assert.notEqual(viaActions.body.request?.state, "succeeded", "a payload naming another repo should be refused, not silently redirected");
});

// ---------------------------------------------------------------- B9
test("B9 MCP update_fix_status: no approval, labelled as assistant, revertible, rate limited", async () => {
  const { data: fix } = await supabase().from("fixes").select("title").eq("category", CAT).limit(1).single();
  const title = fix!.title as string;
  const { data: prior } = await supabase().from("fix_status").select("status").eq("category", CAT).eq("fix_title", title).maybeSingle();
  const priorStatus = (prior?.status as string) ?? "open";
  const mcp = AppClient.withBearer("mcp", s.mcpToken);
  const call = (args: Record<string, unknown>) => mcp.post("/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "update_fix_status", arguments: args } });
  const change = await call({ fixTitle: title, status: "in_progress", note: `${E2E_TAG}: assistant status change` });
  const history = await s.c1.get(`/api/fixes/status?category=${CAT}&fixTitle=${encodeURIComponent(title)}`);
  const { data: audit } = await supabase().from("action_audit_events").select("actor_role, actor_label, event_type").eq("category", CAT).eq("action_type", "mcp_update_fix_status").order("id", { ascending: false }).limit(1);
  const { count: pendingForIt } = await supabase().from("action_requests").select("id", { count: "exact", head: true }).eq("category", CAT).eq("action_type", "mcp_update_fix_status");
  const revert = await call({ fixTitle: title, status: priorStatus, note: `${E2E_TAG}: revert assistant change` });
  const { data: now } = await supabase().from("fix_status").select("status").eq("category", CAT).eq("fix_title", title).maybeSingle();
  const statuses: number[] = [];
  // Burst of no-op updates (back to the prior status) until the per-minute limit trips.
  for (let i = 0; i < 35; i++) statuses.push((await call({ fixTitle: title, status: priorStatus, note: `${E2E_TAG}: rate limit probe` })).status);
  const latest = history.body.history?.[0];
  evidence("B9", {
    fix_title: title, change_status: change.status, result: JSON.stringify(change.body.result ?? change.body.error).slice(0, 160),
    approval_requests_created: pendingForIt, history_latest: latest, audit_latest: audit?.[0], reverted_to: now?.status, prior: priorStatus,
    rate_limit: { first_429_at_call: statuses.indexOf(429) + 1, statuses_tail: statuses.slice(-6) },
  });
  assert.equal(change.status, 200);
  assert.equal(pendingForIt, 0, "applies without an approval request");
  assert.equal(audit?.[0]?.actor_role, "assistant", "audit labels the assistant");
  // Look for an actor field, not the note text (the note itself says "assistant").
  const { note: _note, ...historyFields } = latest ?? {};
  assert.ok(/assistant|mcp/i.test(JSON.stringify(historyFields)), `fix history labels the change as assistant-made (fields: ${Object.keys(latest ?? {}).join(", ")})`);
  assert.equal(now?.status, priorStatus, "revert restores the prior status");
  assert.ok(statuses.includes(429), "rapid calls hit the rate limit");
});

// ---------------------------------------------------------------- Slack (mocked install)
test("Slack: old connection without a channel prompts for one; alert lands in the chosen channel after approval", async () => {
  const channel = env("E2E_SLACK_CHANNEL_ID");
  const connect = await s.c1.request("GET", `/api/integrations/slack/callback?code=${E2E_TAG}&state=${Buffer.from(CAT).toString("base64url")}`);
  const before = await s.c1.get(`/api/integrations?category=${CAT}`);
  const slackBefore = before.body.providers?.find((p: any) => p.id === "slack");
  const noChannel = await requestAction(s.c1, { actionType: "slack_message", payload: { text: `${E2E_TAG} no channel yet` } });
  if (noChannel.body.request?.id) track(noChannel.body.request.id, "Slack");
  const panel = fs.readFileSync(path.join(ROOT, "components", "ConnectToolsPanel.tsx"), "utf-8");
  const save = await s.c1.put("/api/integrations/slack/config", { category: CAT, channel_id: channel });
  const alert = await requestAction(s.c1, { actionType: "slack_message", payload: { text: `${E2E_TAG}: visibility alert test` } });
  track(alert.body.request.id, "Slack");
  const approved = await approveAsClient2(alert.body.request.id);
  const posted = (await providerState()).slack.messages.find((m: any) => m.text.includes(`${E2E_TAG}: visibility alert test`));
  const rb = await rollback(s.c1, alert.body.request.id);
  const rbConfirm = await rollback(s.c1, alert.body.request.id, { confirmManual: true });
  evidence("Slack", {
    connected: slackBefore?.connected, channel_before: slackBefore?.config?.channel_id ?? null,
    request_without_channel: { state: noChannel.body.request?.state, credential: (noChannel.body.request?.pre_checks ?? []).find((c: any) => c.name === "credential_scope")?.message },
    ui_has_reconnect_prompt: /reconnect to choose your channel/i.test(panel), save_channel: save.status,
    alert_state: approved.body.request?.state, posted_channel: posted?.channel, manual_rollback: { instructions: rb.body.instructions, awaiting: rb.body.awaitingConfirmation, confirmed_state: rbConfirm.body.request?.state },
  });
  recordCreated({ kind: "slack_message", id: `${posted?.channel}:${posted?.ts}`, scenario: "Slack", note: "mock workspace" });
  assert.equal(noChannel.body.request?.state, "failed", "no channel -> credential check blocks");
  assert.equal(approved.body.request?.state, "succeeded", String(approved.body.error ?? ""));
  assert.equal(posted?.channel, channel);
  assert.ok(/reconnect to choose your channel/i.test(panel), "Connect Tools shows a 'reconnect to choose your channel' prompt");
});
