// Read-only preflight: checks every requirement the P-01/T-05 e2e
// scenarios depend on, and reports exactly which ones are missing.
// Writes nothing.
//
//   node --import tsx --test tests/e2e/00-preflight.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { assertStaging, env, isLocalStack, isMockMode, optionalEnv, ROOT } from "./lib/env";
import { AppClient } from "./lib/http";
import { stagingAdmin } from "./lib/supabaseAdmin";

const REQUIRED = [
  "E2E_EXPECTED_SUPABASE_URL", "E2E_PRODUCTION_SUPABASE_URL", "SUPABASE_URL", "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_DB_URL",
  "APP_URL", "E2E_BASE_URL", "CRON_SECRET", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "E2E_RUNNER_MODEL",
  "E2E_ALT_RUNNER_MODEL", "GH_REPO", "GH_DISPATCH_TOKEN", "E2E_FOREIGN_REPO",
  "E2E_CLIENT1_EMAIL", "E2E_CLIENT1_PASSWORD", "E2E_CLIENT2_EMAIL", "E2E_CLIENT2_PASSWORD",
  "E2E_OTHER_CLIENT_EMAIL", "E2E_OTHER_CLIENT_PASSWORD", "E2E_OTHER_CATEGORY", "E2E_ADMIN_EMAIL",
  "E2E_ADMIN_PASSWORD", "E2E_CATEGORY", "E2E_AIRTABLE_PAT", "E2E_AIRTABLE_BASE_ID",
];
const NEEDED_LATER = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SLACK_CLIENT_ID", "SLACK_CLIENT_SECRET", "E2E_SLACK_CHANNEL_ID", "RESEND_API_KEY"];

test("required .env.staging values are filled in", () => {
  const notNeeded = isLocalStack() ? ["E2E_PRODUCTION_SUPABASE_URL"] : [];
  const missing = REQUIRED.filter((key) => !notNeeded.includes(key) && !optionalEnv(key));
  const later = NEEDED_LATER.filter((key) => !optionalEnv(key));
  if (later.length) console.log(`  not yet set (needed for Sheets/Slack/email steps): ${later.join(", ")}`);
  assert.deepEqual(missing, [], `missing: ${missing.join(", ")}`);
});

test("INTEGRATION_ENCRYPTION_KEY starts unset (B1 begins in plaintext mode)", () => {
  assert.equal(optionalEnv("INTEGRATION_ENCRYPTION_KEY"), undefined, "the B1 test switches the key on itself");
});

test("SUPABASE_URL is the staging project, GH_REPO is the sandbox", () => {
  assertStaging();
});

test("runner and comparison categories are set up", () => {
  const read = (slug: string) => JSON.parse(fs.readFileSync(path.join(ROOT, "categories", `${slug}.json`), "utf-8"));
  const main = read(env("E2E_CATEGORY"));
  assert.ok(main.task_sets?.control?.length >= 2, "E2E_CATEGORY needs a control set with at least 2 questions");
  const other = read(env("E2E_OTHER_CATEGORY"));
  assert.equal(other.task_sets?.control, undefined, "E2E_OTHER_CATEGORY must have no control set (A4)");
});

test("staging database has the P-01/T-05 tables and both categories", async () => {
  const supabase = stagingAdmin();
  for (const table of ["runs", "approval_policies", "action_requests", "action_audit_events", "issued_tokens"]) {
    const { error } = await supabase.from(table).select("*", { count: "exact", head: true });
    assert.equal(error, null, `table ${table}: ${error?.message} (apply db/supabase-migration.sql)`);
  }
  const { data } = await supabase.from("categories").select("slug").in("slug", [env("E2E_CATEGORY"), env("E2E_OTHER_CATEGORY")]);
  assert.equal(data?.length, 2, "both categories must exist in staging (ingest them first)");
});

test("psql can reach the staging database (needed to apply the migration)", () => {
  const out = execFileSync("psql", [env("SUPABASE_DB_URL"), "-tAc", "select 1"], { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] });
  assert.equal(out.trim(), "1");
});

test("the app is running at E2E_BASE_URL", async () => {
  const res = await fetch(AppClient.baseUrl() + "/api/auth/login", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  assert.equal(res.status, 400, "expected the login route to reject an empty body with 400");
});

for (const [label, emailKey, passwordKey] of [
  ["client1", "E2E_CLIENT1_EMAIL", "E2E_CLIENT1_PASSWORD"],
  ["client2", "E2E_CLIENT2_EMAIL", "E2E_CLIENT2_PASSWORD"],
  ["other client", "E2E_OTHER_CLIENT_EMAIL", "E2E_OTHER_CLIENT_PASSWORD"],
  ["admin", "E2E_ADMIN_EMAIL", "E2E_ADMIN_PASSWORD"],
]) {
  test(`test user ${label} can log in through /api/auth/login`, async () => {
    const client = await AppClient.login(label, env(emailKey), env(passwordKey));
    assert.ok(client);
  });
}

test("provider fakes are running (mock mode only)", async (t) => {
  if (!isMockMode()) return t.skip("real providers in use");
  for (const port of [env("MOCK_ANTHROPIC_PORT"), env("MOCK_PROVIDERS_PORT")]) {
    const res = await fetch(`http://127.0.0.1:${port}/__state`).catch(() => null);
    assert.ok(res, `fake on port ${port} is not running (bash tests/e2e/services.sh start)`);
  }
});

test("GH_DISPATCH_TOKEN can see GH_REPO with issue write access", async (t) => {
  if (isMockMode()) return t.skip("mock mode: GitHub is faked");
  const res = await fetch(`https://api.github.com/repos/${env("GH_REPO")}`, {
    headers: { authorization: `Bearer ${env("GH_DISPATCH_TOKEN")}`, accept: "application/vnd.github+json" },
  });
  assert.equal(res.status, 200, `GitHub returned ${res.status} for GH_REPO`);
  const repo = (await res.json()) as { has_issues: boolean };
  assert.ok(repo.has_issues, "issues must be enabled on the sandbox repo");
});

test("E2E_AIRTABLE_PAT can read the test base", async (t) => {
  if (isMockMode()) return t.skip("mock mode: Airtable is faked");
  const res = await fetch(`https://api.airtable.com/v0/meta/bases/${env("E2E_AIRTABLE_BASE_ID")}/tables`, {
    headers: { authorization: `Bearer ${env("E2E_AIRTABLE_PAT")}` },
  });
  // Records-only PATs may be denied the schema endpoint; 403 is acceptable, 401/404 are not.
  assert.ok([200, 403].includes(res.status), `Airtable returned ${res.status}`);
});

test("wrangler is authenticated (only needed for the Cloudflare preview rerun)", (t) => {
  try {
    const out = execFileSync("npx", ["wrangler", "whoami"], { encoding: "utf-8", cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    if (/not authenticated/i.test(out)) t.skip("wrangler not logged in - needs a human (wrangler login)");
  } catch {
    t.skip("wrangler whoami failed - needs a human (wrangler login)");
  }
});
