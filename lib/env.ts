import { getCloudflareContext } from "@opennextjs/cloudflare";

/** Reads an environment variable/secret, working both locally (Node's
 *  process.env, from .env.local) and on deployed Cloudflare Workers, where
 *  bindings - vars and secrets alike - arrive via the per-request `env`
 *  object and aren't reliably reflected in process.env. */
export function getEnv(key: string): string | undefined {
  if (process.env[key]) return process.env[key];
  try {
    const { env } = getCloudflareContext();
    return (env as Record<string, string | undefined>)[key];
  } catch {
    return undefined;
  }
}
