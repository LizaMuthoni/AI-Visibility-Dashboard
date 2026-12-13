// Shared environment + safety guard for the P-01/T-05 end-to-end checks.
// Every script that writes anything must call assertStaging() first.
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

export const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
// .env.staging for a real hosted staging project; .env.e2e-local (written
// by tests/e2e/setup-local.sh) for the local Supabase stack + provider fakes.
export const ENV_FILE = path.resolve(ROOT, process.env.E2E_ENV_FILE ?? ".env.staging");
export const E2E_TAG = "e2e-test";

let loaded = false;
export function loadStagingEnv(): void {
  if (loaded) return;
  if (!fs.existsSync(ENV_FILE)) throw new Error(`${path.basename(ENV_FILE)} not found at repo root`);
  // The file wins over the shell. process.loadEnvFile keeps variables that are
  // already set, so a run started from a shell that has ANTHROPIC_BASE_URL
  // (e.g. inside Claude Code) sent the runner to the real API instead of the fake.
  Object.assign(process.env, parseEnv(fs.readFileSync(ENV_FILE, "utf-8")));
  loaded = true;
}

export function isPlaceholder(value: string | undefined): boolean {
  return !value || /^<.*>$/.test(value.trim()) || value.includes("<");
}

export function env(key: string): string {
  loadStagingEnv();
  const value = process.env[key];
  if (isPlaceholder(value)) throw new Error(`${key} is not set in .env.staging`);
  return value!.trim();
}

export function optionalEnv(key: string): string | undefined {
  loadStagingEnv();
  const value = process.env[key];
  return isPlaceholder(value) ? undefined : value!.trim();
}

const normalize = (url: string) => url.trim().replace(/\/+$/, "").toLowerCase();

/** Refuses to continue unless SUPABASE_URL is the declared staging project
 *  and is not the declared production project. */
export function isLocalStack(): boolean {
  const host = new URL(env("SUPABASE_URL")).hostname;
  return host === "127.0.0.1" || host === "localhost";
}

/** true when outbound providers and the LLM are the local fakes. */
export function isMockMode(): boolean {
  return optionalEnv("E2E_MODE") === "mock";
}

export function assertStaging(): void {
  const actual = normalize(env("SUPABASE_URL"));
  const expected = normalize(env("E2E_EXPECTED_SUPABASE_URL"));
  // A hosted run must name production so it can be refused; a local stack
  // on 127.0.0.1 cannot be production.
  const production = isLocalStack() ? optionalEnv("E2E_PRODUCTION_SUPABASE_URL") : env("E2E_PRODUCTION_SUPABASE_URL");
  if (production && actual === normalize(production)) throw new Error("SAFETY STOP: SUPABASE_URL is the production project.");
  if (actual !== expected) throw new Error("SAFETY STOP: SUPABASE_URL does not match E2E_EXPECTED_SUPABASE_URL.");
  if (normalize(env("NEXT_PUBLIC_SUPABASE_URL")) !== actual) {
    throw new Error("SAFETY STOP: NEXT_PUBLIC_SUPABASE_URL differs from SUPABASE_URL.");
  }
  if (/LizaMuthoni\/AI-Visibility-Dashboard/i.test(env("GH_REPO"))) {
    throw new Error("SAFETY STOP: GH_REPO is the main repo, not the e2e sandbox.");
  }
}

/** Every secret value from .env.staging, used by the leak scanner to look
 *  for exact matches in captured responses and logs. */
export function knownSecretValues(): string[] {
  loadStagingEnv();
  const secretKeys = [
    "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_URL", "CRON_SECRET", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY",
    "INTEGRATION_ENCRYPTION_KEY", "RESEND_API_KEY", "GH_DISPATCH_TOKEN", "GOOGLE_CLIENT_SECRET",
    "SLACK_CLIENT_SECRET", "E2E_AIRTABLE_PAT", "E2E_CLIENT1_PASSWORD", "E2E_CLIENT2_PASSWORD",
    "E2E_OTHER_CLIENT_PASSWORD", "E2E_ADMIN_PASSWORD",
  ];
  return secretKeys.map((key) => process.env[key]).filter((v): v is string => !isPlaceholder(v) && v!.length >= 8);
}
