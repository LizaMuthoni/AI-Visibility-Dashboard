#!/usr/bin/env tsx
// Updates an existing admin account's password (Supabase Auth).
//
//   tsx scripts/set-admin-password.ts <email> <new-password>
import { supabase } from "../lib/supabase";

async function main() {
  const [, , email, password] = process.argv;
  if (!email || !password) {
    console.error("Usage: tsx scripts/set-admin-password.ts <email> <new-password>");
    process.exit(1);
  }

  const { data, error } = await supabase.auth.admin.listUsers();
  if (error) {
    console.error("Failed to list users:", error.message);
    process.exit(1);
  }

  const user = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
  if (!user) {
    console.error(`No account found for ${email}.`);
    process.exit(1);
  }

  const { error: updateErr } = await supabase.auth.admin.updateUserById(user.id, { password });
  if (updateErr) {
    console.error("Failed to update password:", updateErr.message);
    process.exit(1);
  }

  console.log(`Password updated for ${email}.`);
}

main();
