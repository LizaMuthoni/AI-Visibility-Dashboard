/** @type {import('next').NextConfig} */
const nextConfig = {
  // Pin the workspace root: this project's dir has its own lockfile, but a
  // parent directory (C:\Users\LIZZA) also has one, which makes Next.js
  // guess wrong and warn on every build.
  outputFileTracingRoot: import.meta.dirname,
  // better-sqlite3 is a native module: keep it external to the server bundle
  // so webpack doesn't try to parse its .node binary.
  serverExternalPackages: ["better-sqlite3"],
  // Next.js only bundles files it can trace from imports. data/kordi.db,
  // db/schema.sql, and the source JSON read directly off disk (by lib/db.ts,
  // scripts/ingest.ts, etc.) aren't imported, so force-include them or the
  // deployed function won't find them.
  outputFileTracingIncludes: {
    "/**": [
      "./data/kordi.db",
      "./db/schema.sql",
      "./categories/**",
      "./data/sessions/**",
      "./data/fixes/**",
    ],
  },
};

export default nextConfig;
