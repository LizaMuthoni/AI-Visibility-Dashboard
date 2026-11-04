#!/usr/bin/env tsx
// Creates a real login (Supabase Auth, role="team") for a staff member AND
// adds them to the team_members directory table so they show up on
// /admin/team - unlike client logins, "team" role gets full category/agent
// visibility (see lib/auth/session.ts) but is still blocked from /admin/*
// (clients/team roster/monitoring), which stays admin-only.
//
//   tsx scripts/seed-team-member.ts <name> <email> <password> [roleTitle]
import { supabase } from "../lib/supabase";

async function main() {
  const [, , name, email, password, roleTitle] = process.argv;
  if (!name || !email || !password) {
    console.error("Usage: tsx scripts/seed-team-member.ts <name> <email> <password> [roleTitle]");
    process.exit(1);
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: "team" },
  });
  if (error || !data?.user) {
    console.error("Failed to create login:", error?.message);
    process.exit(1);
  }

  const { error: teamError } = await supabase.from("team_members").insert({
    name,
    email,
    role_title: roleTitle || "Team Member",
  });
  if (teamError) {
    console.warn(`Login created, but failed to add to team_members directory: ${teamError.message}`);
  }

  console.log(`Created team login for ${name} (${email}).`);
}

main();
