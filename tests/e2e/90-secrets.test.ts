// B10 - scans every API response and command/log output captured during the
// run for tokens, keys, webhook URLs and ciphertext. Runs last.
//
//   E2E_ENV_FILE=.env.e2e-local node --import tsx --test tests/e2e/90-secrets.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ARTIFACT_DIR, capture, scanCaptures } from "./lib/secrets";
import { evidence } from "./lib/tools";

test("B10 no secrets in captured responses or logs", () => {
  const logsDir = path.join(ARTIFACT_DIR, "logs");
  if (fs.existsSync(logsDir)) {
    for (const file of fs.readdirSync(logsDir)) capture(`log ${file}`, fs.readFileSync(path.join(logsDir, file), "utf-8"));
  }
  // The token-issuance response is the one place a token is meant to appear (shown once).
  const allowed = (source: string) => /POST \/api\/integrations\/(mcp|vscode)\/token -> 200/.test(source);
  const hits = scanCaptures(allowed);
  const summary = hits.map((h) => ({ source: h.source.replace(/\s+/g, " ").slice(0, 120), kind: h.kind, excerpt: h.excerpt }));
  const unique = [...new Map(summary.map((h) => [`${h.source}|${h.kind}`, h])).values()];
  evidence("B10", { hits: unique.length, details: unique.slice(0, 40) });
  assert.equal(unique.length, 0, `secret-shaped values found:\n${unique.map((h) => `  ${h.kind} in ${h.source}: ${h.excerpt}`).join("\n")}`);
});
