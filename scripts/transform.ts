// npm run transform -- --category <slug>
//
// The Data Transformer: the single entry point that takes raw agent output
// (data/sessions/<slug>/*.json, produced by runner/run.ts + runner/run-openai.ts
// calling the Claude/OpenAI APIs) and turns it into everything the frontend
// reads - //   1. ingest    -> parses + validates the raw session JSON into data/kordi.db
//   2. aggregate -> computes the 9 metrics_cache blobs the dashboard renders
//   3. sync      -> mirrors categories/entities/sessions/mentions/sources AND
//                   the computed metrics into Supabase, so the online
//                   database is always the live copy of the latest run
//
// Run for one category, or omit --category to transform every category
// found under categories/*.json (used by the GitHub Actions cron job).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureSchema } from "../lib/db";
import { ingestCategory } from "./ingest";
import { aggregateCategory } from "./aggregate";
import { syncCategoryRawDataToSupabase } from "../lib/syncRawData";
import { loadPromptOverrides } from "../lib/promptOverridesServer";

if (fs.existsSync(path.join(process.cwd(), ".env.local"))) {
  const envContent = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf-8");
  envContent.split("\n").forEach((line) => {
    const [key, ...rest] = line.split("=");
    if (key && key.trim() && !key.startsWith("#")) {
      process.env[key.trim()] = rest.join("=").trim();
    }
  });
}

function parseArgs(argv: string[]) {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        args[key] = next;
        i++;
      } else {
        args[key] = "true";
      }
    }
  }
  return args;
}

function listCategorySlugs(): string[] {
  const dir = path.join(process.cwd(), "categories");
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""));
}

async function transformCategory(slug: string) {
  console.log(`=== Transforming "${slug}" ===`);
  const result = ingestCategory(slug, await loadPromptOverrides(slug));
  console.log(`  ingested ${result.ingested} sessions (${result.skipped} skipped)`);

  await aggregateCategory(slug);

  const sync = await syncCategoryRawDataToSupabase(slug).catch((err) => ({
    synced: false,
    reason: (err as Error).message,
  }));
  console.log(sync.synced ? "  synced raw data to Supabase" : `  Supabase sync skipped: ${sync.reason}`);
}

async function main() {
  ensureSchema();
  const args = parseArgs(process.argv.slice(2));
  const slugs = args.category ? [args.category] : listCategorySlugs();

  for (const slug of slugs) {
    await transformCategory(slug);
  }
  console.log(`Done. Transformed ${slugs.length} categor${slugs.length === 1 ? "y" : "ies"}.`);
}

const isMainModule =
  !!process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMainModule) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
