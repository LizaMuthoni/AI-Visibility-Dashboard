// Admin-only operations for provisioning client logins: creates/updates the
// underlying Supabase Auth user (via the service-role Admin API) and keeps
// the client_accounts bookkeeping table in sync so the admin UI can list
// provisioning status without calling the Admin API just to render a list.
import { supabase } from "../supabase";

export interface ClientAccountInfo {
  category: string;
  clientId: string;
  authUserId: string;
  allowedAgents: string[];
  status: ClientAccountStatus;
  createdAt: string;
  updatedAt: string;
}

export type ClientAccountStatus = "active" | "suspended" | "canceled";

/** Client ID == `<category>@agentsquared.com` by design - it IS the
 *  Supabase Auth email, not a separate synthetic address. Exported so the
 *  login route can resolve a bare category slug (typed without the domain)
 *  to the same address. */
export function clientIdToEmail(clientId: string): string {
  return clientId.includes("@") ? clientId : `${clientId}@agentsquared.com`;
}

/** Client preview needs only the selected category's grants. */
export async function clientAgentGrants(category: string): Promise<string[]> {
  const { data, error } = await supabase.from("client_accounts")
    .select("allowed_agents").eq("category", category).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.allowed_agents as string[] | null) ?? [];
}

export async function listClientAccounts(): Promise<ClientAccountInfo[]> {
  const { data, error } = await supabase
    .from("client_accounts")
    .select("category, client_id, auth_user_id, allowed_agents, status, created_at, updated_at")
    .order("category", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    category: r.category as string,
    clientId: r.client_id as string,
    authUserId: r.auth_user_id as string,
    allowedAgents: (r.allowed_agents as string[] | null) ?? [],
    status: (r.status as ClientAccountStatus | null) ?? "active",
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  }));
}

/** When each login last signed in, by Supabase Auth user id (ADM-03):
 *  null for a login nobody has used yet. Setting a password from an invite
 *  link signs in, so an invite counts as accepted once this is set. */
export async function listLastSignIns(): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Failed to list users: ${error.message}`);
    for (const user of data.users) out.set(user.id, user.last_sign_in_at ?? null);
    if (data.users.length < 200) break;
  }
  return out;
}

/** New clients start with zero agent access by design - the admin has to
 *  explicitly grant each one afterward via updateClientAgents(). */
export async function createClientAccount(category: string, password: string): Promise<ClientAccountInfo> {
  const clientId = clientIdToEmail(category);

  const { data, error } = await supabase.auth.admin.createUser({
    email: clientId,
    password,
    email_confirm: true,
    app_metadata: { role: "client", category, client_id: clientId, allowed_agents: [] },
  });
  if (error || !data?.user) throw new Error(error?.message || "Failed to create the account.");

  const now = new Date().toISOString();
  const { error: upsertError } = await supabase
    .from("client_accounts")
    .upsert({ category, client_id: clientId, auth_user_id: data.user.id, allowed_agents: [], created_at: now, updated_at: now });
  if (upsertError) throw new Error(upsertError.message);

  return { category, clientId, authUserId: data.user.id, allowedAgents: [], status: "active" as ClientAccountStatus, createdAt: now, updatedAt: now };
}

export async function resetClientPassword(category: string, password: string): Promise<void> {
  const { data: row, error } = await supabase
    .from("client_accounts")
    .select("auth_user_id")
    .eq("category", category)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new Error("No account exists for this category yet.");

  const { error: updateError } = await supabase.auth.admin.updateUserById(row.auth_user_id as string, { password });
  if (updateError) throw new Error(updateError.message);

  await supabase.from("client_accounts").update({ updated_at: new Date().toISOString() }).eq("category", category);
}

/** Replaces the full set of agent ids a client can access. Updates the
 *  Supabase Auth user's app_metadata (so it's in the JWT on their next
 *  sign-in/token refresh with no extra DB query) and the bookkeeping table
 *  (so the admin UI can show current state immediately). */
export async function updateClientAgents(category: string, allowedAgents: string[]): Promise<void> {
  const { data: row, error } = await supabase
    .from("client_accounts")
    .select("auth_user_id, client_id")
    .eq("category", category)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new Error("No account exists for this category yet.");

  const { error: updateError } = await supabase.auth.admin.updateUserById(row.auth_user_id as string, {
    app_metadata: { role: "client", category, client_id: row.client_id, allowed_agents: allowedAgents },
  });
  if (updateError) throw new Error(updateError.message);

  await supabase
    .from("client_accounts")
    .update({ allowed_agents: allowedAgents, updated_at: new Date().toISOString() })
    .eq("category", category);
}

export async function removeClientAccount(category: string): Promise<void> {
  const { data: row, error } = await supabase
    .from("client_accounts")
    .select("auth_user_id")
    .eq("category", category)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return;

  await supabase.auth.admin.deleteUser(row.auth_user_id as string);
  await supabase.from("client_accounts").delete().eq("category", category);
}

/** Used by the login route to block sign-in for a suspended/canceled
 *  account before even checking the password, so a disabled client can't
 *  slip in on a still-valid Supabase Auth session. */
export async function getClientStatus(category: string): Promise<ClientAccountStatus | null> {
  const { data, error } = await supabase
    .from("client_accounts")
    .select("status")
    .eq("category", category)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.status as ClientAccountStatus | undefined) ?? null;
}

export async function updateClientStatus(category: string, status: ClientAccountStatus): Promise<void> {
  const { error } = await supabase
    .from("client_accounts")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("category", category);
  if (error) throw new Error(error.message);
}


/** Creates a category login for an invited client (J-07) with a random
 *  password nobody sees; the client chooses their own through the
 *  set-password link. */
export async function createInvitedClientAccount(category: string): Promise<ClientAccountInfo> {
  const { randomBytes } = await import("node:crypto");
  return createClientAccount(category, randomBytes(24).toString("base64url"));
}

/** A one-time token that lets whoever holds it set the login's password.
 *  generateLink only returns the token - it sends no email itself. */
export async function createSetPasswordToken(clientId: string): Promise<string> {
  const { data, error } = await supabase.auth.admin.generateLink({ type: "recovery", email: clientId });
  const token = data?.properties?.hashed_token;
  if (error || !token) throw new Error(error?.message || "Couldn't create a set-password link.");
  return token;
}
