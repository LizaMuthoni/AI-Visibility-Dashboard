// Admin-only CRUD for the internal team roster (see db/supabase-migration.sql's
// team_members table). This is a directory of people, not a login system -
// team members don't sign in through this table.
import { supabase } from "../supabase";

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  roleTitle: string;
  status: "active" | "invited" | "suspended";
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
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

export async function listTeamMembers(): Promise<TeamMember[]> {
  const { data, error } = await supabase
    .from("team_members")
    .select("id, name, email, role_title, status, created_at, updated_at")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapRow);
}

export async function createTeamMember(name: string, email: string, roleTitle: string): Promise<TeamMember> {
  const { data, error } = await supabase
    .from("team_members")
    .insert({ name, email, role_title: roleTitle })
    .select("id, name, email, role_title, status, created_at, updated_at")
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

export async function removeTeamMember(id: string): Promise<void> {
  const { error } = await supabase.from("team_members").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
