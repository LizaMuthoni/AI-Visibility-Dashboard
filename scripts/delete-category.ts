#!/usr/bin/env tsx
// Permanently deletes every trace of a category from Supabase + the Supabase
// Auth login (if provisioned) - used for removing demo/placeholder clients.
//
//   tsx scripts/delete-category.ts <slug>
//
// Most category-scoped tables cascade-delete automatically via their
// `category REFERENCES categories(slug) ON DELETE CASCADE` foreign key
// (entities, sessions, mentions, sources, verticals, questions, domain_tags,
// fixes, fix_status, dashboard_pins, client_accounts, metrics_snapshots).
// metrics_cache, chat_sessions (+ its chat_messages via a separate cascade),
// and integrations have NO such foreign key, so they're deleted explicitly
// first - otherwise they'd be left behind as orphaned rows.
import { supabase } from "../lib/supabase";

async function main() {
  const [, , slug] = process.argv;
  if (!slug) {
    console.error("Usage: tsx scripts/delete-category.ts <slug>");
    process.exit(1);
  }

  const { data: categoryRow } = await supabase.from("categories").select("slug, brand").eq("slug", slug).maybeSingle();
  if (!categoryRow) {
    console.error(`No category "${slug}" found - nothing to delete.`);
    process.exit(1);
  }

  console.log(`Deleting category "${slug}" (${categoryRow.brand})...`);

  const { data: account } = await supabase
    .from("client_accounts")
    .select("auth_user_id")
    .eq("category", slug)
    .maybeSingle();

  for (const table of ["metrics_cache", "chat_sessions", "integrations"]) {
    const { error, count } = await supabase.from(table).delete({ count: "exact" }).eq("category", slug);
    if (error) throw new Error(`Failed to delete from ${table}: ${error.message}`);
    console.log(`  - ${table}: removed ${count ?? 0} row(s)`);
  }

  const { error: catError } = await supabase.from("categories").delete().eq("slug", slug);
  if (catError) throw new Error(`Failed to delete categories row: ${catError.message}`);
  console.log("  - categories (+ cascaded entities/sessions/mentions/sources/verticals/questions/domain_tags/fixes/fix_status/dashboard_pins/client_accounts/metrics_snapshots): removed");

  if (account?.auth_user_id) {
    const { error: authError } = await supabase.auth.admin.deleteUser(account.auth_user_id as string);
    if (authError) {
      console.warn(`  - WARNING: could not delete Supabase Auth login (${authError.message}) - remove it manually from the Supabase dashboard.`);
    } else {
      console.log("  - Supabase Auth login: removed");
    }
  } else {
    console.log("  - Supabase Auth login: none provisioned, nothing to remove");
  }

  console.log(`Done. "${slug}" is fully deleted from Supabase.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
