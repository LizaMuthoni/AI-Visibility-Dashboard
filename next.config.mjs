/** @type {import('next').NextConfig} */
const nextConfig = {
  // better-sqlite3 is a native module: keep it external to the server bundle
  // so webpack doesn't try to parse its .node binary.
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
