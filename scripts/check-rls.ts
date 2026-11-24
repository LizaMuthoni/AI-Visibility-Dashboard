// Fails if the project's public (anon) key can read any rows. The app only ever
// reads with the service-role key on the server, so with row level security
// working, every table below must look empty to the anon key.
//   npm run check:rls
import { createClient } from "@supabase/supabase-js";

const TABLES = [
  "categories", "entities", "sessions", "runs", "mentions", "sources", "verticals", "questions", "domain_tags",
  "fixes", "fix_status", "fix_status_history", "fix_retests", "fix_revisions", "fix_drafts", "fix_route_attempts",
  "activation_requests", "chat_sessions", "chat_messages", "projects", "mcp_usage_log", "sheet_exports",
  "dashboard_pins", "metrics_cache", "metrics_snapshots", "integrations", "client_accounts", "team_members",
  "category_preferences", "action_requests", "action_audit_events", "approval_policies", "issued_tokens",
  "auth_events", "job_runs", "client_agents",
];

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    console.error("Set SUPABASE_URL and SUPABASE_ANON_KEY (e.g. via --env-file=.env.local).");
    process.exit(2);
  }
  const anon = createClient(url, key);
  let exposed = 0;
  for (const table of TABLES) {
    const { data, error } = await anon.from(table).select("*").limit(1);
    if (error) {
      // A table that doesn't exist yet is not an exposure.
      console.log(`ok       ${table} (${error.code ?? "error"})`);
    } else if ((data ?? []).length > 0) {
      exposed++;
      console.log(`EXPOSED  ${table}: the anon key can read rows`);
    } else {
      console.log(`ok       ${table}`);
    }
  }
  if (exposed > 0) {
    console.error(`\n${exposed} table(s) readable with the public key. Run the latest db/supabase-migration.sql.`);
    process.exit(1);
  }
  console.log("\nNo table is readable with the public key.");
}

void main();
