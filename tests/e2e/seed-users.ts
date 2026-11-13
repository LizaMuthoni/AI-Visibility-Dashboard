#!/usr/bin/env tsx
// Creates the four staging-only e2e test users (idempotent: existing users
// are left as they are). Same mechanism as scripts/seed-admin.ts and
// lib/auth/provisioning.ts - supabase.auth.admin.createUser with the
// app_metadata the login route reads. Client 2 is created directly because
// the app only provisions one client login per category.
//
//   node --import tsx tests/e2e/seed-users.ts
import { assertStaging, E2E_TAG, env } from "./lib/env";
import { recordCreated } from "./lib/cleanup";
import { stagingAdmin } from "./lib/supabaseAdmin";

assertStaging();
const supabase = stagingAdmin();
const category = env("E2E_CATEGORY");
const otherCategory = env("E2E_OTHER_CATEGORY");

const users = [
  { key: "client1", email: env("E2E_CLIENT1_EMAIL"), password: env("E2E_CLIENT1_PASSWORD"), meta: { role: "client", category, client_id: env("E2E_CLIENT1_EMAIL"), allowed_agents: [] } },
  { key: "client2", email: env("E2E_CLIENT2_EMAIL"), password: env("E2E_CLIENT2_PASSWORD"), meta: { role: "client", category, client_id: env("E2E_CLIENT2_EMAIL"), allowed_agents: [] } },
  { key: "other", email: env("E2E_OTHER_CLIENT_EMAIL"), password: env("E2E_OTHER_CLIENT_PASSWORD"), meta: { role: "client", category: otherCategory, client_id: env("E2E_OTHER_CLIENT_EMAIL"), allowed_agents: [] } },
  { key: "admin", email: env("E2E_ADMIN_EMAIL"), password: env("E2E_ADMIN_PASSWORD"), meta: { role: "admin" } },
];

async function findUser(email: string) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (hit || data.users.length < 200) return hit ?? null;
  }
  return null;
}

async function main() {
for (const user of users) {
  const existing = await findUser(user.email);
  if (existing) {
    const meta = existing.app_metadata ?? {};
    const matches = meta.role === user.meta.role && (user.meta.role === "admin" || meta.category === (user.meta as { category?: string }).category);
    console.log(`${user.key}: exists (${existing.id})${matches ? "" : " - WARNING: role/category differs from what the tests expect"}`);
    continue;
  }
  const { data, error } = await supabase.auth.admin.createUser({
    email: user.email,
    password: user.password,
    email_confirm: true,
    app_metadata: user.meta,
    user_metadata: { tag: E2E_TAG },
  });
  if (error || !data.user) throw new Error(`Failed to create ${user.key}: ${error?.message}`);
  recordCreated({ kind: "auth_user", id: data.user.id, scenario: "setup", note: user.key });
  console.log(`${user.key}: created (${data.user.id})`);
}
}

main().catch((err) => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
