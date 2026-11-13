// B1/B2 rerun in the Cloudflare Workers runtime (local `opennextjs-cloudflare
// preview`, no wrangler login). Limited to steps with no outbound provider
// calls, because the fetch preload that routes providers to the local fakes
// cannot be loaded into workerd.
//
//   E2E_ENV_FILE=.env.e2e-local E2E_BASE_URL=http://localhost:8787 \
//     node --import tsx --test --test-concurrency=1 tests/e2e/30-workers-preview.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { assertStaging, env } from "./lib/env";
import { AppClient } from "./lib/http";
import { stagingAdmin } from "./lib/supabaseAdmin";
import { evidence } from "./lib/tools";
import { hashIssuedToken } from "../../lib/secretCrypto";

const CAT = env("E2E_CATEGORY");
const s: Record<string, any> = {};

test("staging guard + login through the Workers runtime", async () => {
  assertStaging();
  s.c1 = await AppClient.login("client1-workers", env("E2E_CLIENT1_EMAIL"), env("E2E_CLIENT1_PASSWORD"));
});

test("Workers B1: integration secret is encrypted on write with INTEGRATION_ENCRYPTION_KEY", async () => {
  const save = await s.c1.post("/api/fixes/airtable", { category: CAT, apiKey: env("E2E_AIRTABLE_PAT"), baseId: env("E2E_AIRTABLE_BASE_ID") });
  const { data } = await stagingAdmin().from("integrations").select("access_token").eq("category", CAT).eq("provider", "airtable").single();
  evidence("Workers-B1", { save: save.status, error: save.body.error ?? null, stored_ciphertext: data?.access_token?.startsWith("asqenc:v1:") });
  assert.equal(save.status, 200, String(save.body.error ?? ""));
  assert.ok(data?.access_token?.startsWith("asqenc:v1:"), "row holds ciphertext");
});

test("Workers B2: issued token is hash-only, usable, and rejected after revoke", async () => {
  const issued = await s.c1.post("/api/integrations/mcp/token", { category: CAT });
  const { data: row } = await stagingAdmin().from("issued_tokens").select("token_hash").eq("id", issued.body.id).single();
  const mcp = () => AppClient.withBearer("mcp-workers", issued.body.token).post("/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_visibility_overview", arguments: {} } });
  const use = await mcp();
  const revoke = await s.c1.del("/api/integrations/tokens", { category: CAT, tokenId: issued.body.id });
  const after = await mcp();
  evidence("Workers-B2", { issue: issued.status, hash_only: row?.token_hash === (await hashIssuedToken(issued.body.token)), mcp_call: use.status, revoke: revoke.status, after_revoke: after.status });
  assert.equal(issued.status, 200);
  assert.equal(row?.token_hash, await hashIssuedToken(issued.body.token));
  assert.equal(use.status, 200);
  assert.equal(after.status, 401);
});
