/** @type {import('next').NextConfig} */
const nextConfig = {
  // Pin the workspace root: this project's dir has its own lockfile, but a
  // parent directory (C:\Users\LIZZA) also has one, which makes Next.js
  // guess wrong and warn on every build.
  outputFileTracingRoot: import.meta.dirname,
  // better-sqlite3 is a native module, only ever imported by the local
  // ingest/aggregate/db-init scripts (not by any page/route in the deployed
  // app - lib/metrics.ts and lib/queries.ts read from Supabase at runtime).
  // Keep it external so webpack doesn't try to parse its .node binary in
  // the rare case something still pulls it in (e.g. /api/refresh locally).
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;

// Lets `next dev` integrate with the Workers runtime (Cloudflare bindings
// available via getCloudflareContext) without needing `opennextjs-cloudflare
// preview` for everyday local development.
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
initOpenNextCloudflareForDev();
