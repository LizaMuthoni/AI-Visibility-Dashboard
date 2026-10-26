// Anon-key Supabase client used only for Auth operations (sign in, verify a
// session token, refresh). Separate from lib/supabase.ts's service-role
// client, which is used for all regular data reads/writes and for the Admin
// API (creating/resetting client accounts) - never for verifying a signed-in
// user's own token, since the service-role key must never reach the browser
// or be used to "verify" who's calling (it's always-authorized by design).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from "../env";

let client: SupabaseClient | null = null;

export function getSupabaseAuthClient(): SupabaseClient {
  if (client) return client;
  const url = getEnv("SUPABASE_URL");
  const anonKey = getEnv("SUPABASE_ANON_KEY");
  if (!url || !anonKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_ANON_KEY in environment");
  }
  // No browser storage exists in this runtime (server-only, short-lived per
  // request) - we manage the access/refresh tokens ourselves via cookies.
  client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}
