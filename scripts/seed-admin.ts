#!/usr/bin/env tsx
// One-off script to create the first admin account.
//
//   tsx scripts/seed-admin.ts <email> <password>
//
// Safe to re-run with a different password for the same email - Supabase
// will just error "already registered" if the user already exists; use the
// admin UI's reset-password-equivalent (supabase.auth.admin.updateUserById)
// by hand in that case, or delete the user from the Supabase dashboard
// first if you really want to recreate it.
import { supabase } from "../lib/supabase";

async function main() {
  const [, , email, password] = process.argv;
  if (!email || !password) {
    console.error("Usage: tsx scripts/seed-admin.ts <email> <password>");
    process.exit(1);
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: "admin" },
  });

  if (error) {
    console.error("Failed to create admin:", error.message);
    process.exit(1);
  }

  console.log(`Created admin ${data.user?.email} (${data.user?.id}).`);
}

main();
