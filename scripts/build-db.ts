// npm run build:db  (also wired into `vercel-build`)
//
// Rebuilds data/kordi.db from scratch out of the checked-in source files
// (categories/*.json + data/sessions/**/*.json) for every category. This
// lets a fresh Vercel build produce a fully-populated database even though
// data/kordi.db itself is gitignored and never committed.

import fs from "node:fs";
import path from "node:path";
import { ensureSchema } from "../lib/db";
import { ingestCategory } from "./ingest";
import { aggregateCategory } from "./aggregate";
import { loadPromptOverrides } from "../lib/promptOverridesServer";

const CATEGORIES_DIR = path.join(process.cwd(), "categories");

function listCategorySlugs(): string[] {
  return fs
    .readdirSync(CATEGORIES_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""));
}

async function main() {
  ensureSchema();
  const slugs = listCategorySlugs();
  console.log(`Building data/kordi.db for ${slugs.length} categories: ${slugs.join(", ")}`);
  for (const slug of slugs) {
    const result = ingestCategory(slug, await loadPromptOverrides(slug));
    console.log(`  ${slug}: ${result.ingested} sessions ingested, ${result.skipped} skipped`);
    await aggregateCategory(slug);
  }
  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
