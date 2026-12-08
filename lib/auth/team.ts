// Admin-only CRUD for the internal team roster (see db/supabase-migration.sql's
// team_members table), plus login provisioning for that roster - mirrors
// lib/auth/provisioning.ts's client account flow (create login, reset
// password, the plaintext is only ever returned once). Unlike clients,
// a team member can be provisioned as "admin", "team" or read-only ("viewer") - see roles.ts.
import { supabase } from "../supabase";
import type { TeamAuthRole } from "./roles";

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  roleTitle: string;
  status: "active" | "invited" | "suspended";
  authUserId: string | null;
  authRole: TeamAuthRole;
  createdAt: string;
  updatedAt: string;
}

function mapRow(r: Record<string, unknown>): TeamMember {
  return {
    id: r.id as string,
    name: r.name as string,
    email: r.email as string,
    roleTitle: r.role_title as string,
    status: r.status as TeamMember["status"],
    authUserId: (r.auth_user_id as string) ?? null,
    authRole: (r.auth_role as TeamMember["authRole"]) ?? "team",
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

export async function listTeamMembers(): Promise<TeamMember[]> {
  const { data, error } = await supabase
    .from("team_members")
    .select("id, name, email, role_title, status, auth_user_id, auth_role, created_at, updated_at")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapRow);
}

export async function createTeamMember(name: string, email: string, roleTitle: string): Promise<TeamMember> {
  const { data, error } = await supabase
    .from("team_members")
    .insert({ name, email, role_title: roleTitle })
    .select("id, name, email, role_title, status, auth_user_id, auth_role, created_at, updated_at")
    .single();
  if (error) throw new Error(error.message);
  return mapRow(data);
}

export async function updateTeamMember(
  id: string,
  updates: { name?: string; roleTitle?: string; status?: TeamMember["status"] }
): Promise<void> {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (updates.name !== undefined) patch.name = updates.name;
  if (updates.roleTitle !== undefined) patch.role_title = updates.roleTitle;
  if (updates.status !== undefined) patch.status = updates.status;
  const { error } = await supabase.from("team_members").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
}

/** Creates the Supabase Auth user for a roster row that doesn't have one
 *  yet, using the email already on file - this is the "provision a login"
 *  step, separate from adding someone to the roster. */
export async function createTeamLogin(id: string, password: string, authRole: TeamMember["authRole"]): Promise<void> {
  const { data: row, error } = await supabase.from("team_members").select("email, auth_user_id").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new Error("Team member not found.");
  if (row.auth_user_id) throw new Error("This person already has a login - use reset instead.");

  const email = row.email as string;
  const { data, error: createError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: authRole },
  });

  let authUserId: string;
  if (createError || !data?.user) {
    // The email may already belong to an existing Supabase Auth user - e.g. an
    // admin seeded directly via scripts/seed-admin.ts before being added to
    // this roster. Link to that account and set the requested password/role
    // on it instead of failing outright.
    const existing = await findAuthUserByEmail(email);
    if (!existing) throw new Error(createError?.message || "Failed to create the login.");
    const { error: linkError } = await supabase.auth.admin.updateUserById(existing.id, {
      password,
      app_metadata: { role: authRole },
    });
    if (linkError) throw new Error(linkError.message);
    authUserId = existing.id;
  } else {
    authUserId = data.user.id;
  }

  const { error: updateError } = await supabase
    .from("team_members")
    .update({ auth_user_id: authUserId, auth_role: authRole, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (updateError) throw new Error(updateError.message);
}

async function findAuthUserByEmail(email: string) {
  const { data, error } = await supabase.auth.admin.listUsers();
  if (error) return null;
  return data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase()) ?? null;
}

export async function resetTeamPassword(id: string, password: string): Promise<void> {
  const { data: row, error } = await supabase.from("team_members").select("auth_user_id").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row?.auth_user_id) throw new Error("This person doesn't have a login yet - create one first.");

  const { error: updateError } = await supabase.auth.admin.updateUserById(row.auth_user_id as string, { password });
  if (updateError) throw new Error(updateError.message);

  await supabase.from("team_members").update({ updated_at: new Date().toISOString() }).eq("id", id);
}

/** Promotes/demotes between admin and team - updates the Supabase Auth
 *  user's app_metadata (what actually gates /admin/* access) and the
 *  roster's own auth_role column (so the admin UI can show it without a
 *  separate Admin API call). */
export async function updateTeamAuthRole(id: string, authRole: TeamMember["authRole"]): Promise<void> {
  const { data: row, error } = await supabase.from("team_members").select("auth_user_id").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row?.auth_user_id) throw new Error("This person doesn't have a login yet - create one first.");

  const { error: updateError } = await supabase.auth.admin.updateUserById(row.auth_user_id as string, {
    app_metadata: { role: authRole },
  });
  if (updateError) throw new Error(updateError.message);

  await supabase.from("team_members").update({ auth_role: authRole, updated_at: new Date().toISOString() }).eq("id", id);
}

/** Used by the login route to block sign-in for a suspended team/admin
 *  account before even checking the password - the status column already
 *  existed but did nothing to actually gate sign-in until this. */
export async function getTeamStatusByAuthUserId(authUserId: string): Promise<TeamMember["status"] | null> {
  const { data, error } = await supabase.from("team_members").select("status").eq("auth_user_id", authUserId).maybeSingle();
  if (error) return null;
  return (data?.status as TeamMember["status"] | undefined) ?? null;
}

export async function removeTeamMember(id: string): Promise<void> {
  const { data: row } = await supabase.from("team_members").select("auth_user_id").eq("id", id).maybeSingle();
  if (row?.auth_user_id) {
    await supabase.auth.admin.deleteUser(row.auth_user_id as string);
  }
  const { error } = await supabase.from("team_members").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
