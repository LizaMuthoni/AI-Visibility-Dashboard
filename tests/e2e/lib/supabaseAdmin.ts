// Service-role client for test setup and for asserting stored state
// (hash-only tokens, ciphertext rows, audit events). Guarded to staging.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { assertStaging, env } from "./env";

let client: SupabaseClient | null = null;

export function stagingAdmin(): SupabaseClient {
  assertStaging();
  client ??= createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}
