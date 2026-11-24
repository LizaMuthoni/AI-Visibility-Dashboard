// npm run fixes:generate -- --category <slug> [--promote <id>[,<id>...]]
//
// Lists the fix candidates generated from the category's failed sessions
// (T-09, lib/opportunities.ts). Run "npm run aggregate" first: it computes
// them into metrics_cache under "fix_candidates".
//
// --promote appends the named candidates to data/fixes/<slug>.json after the
// existing fixes, so a reviewed candidate joins the fix list. Each one gets a
// pinned stable id (lib/fixId.ts), so editing its title later keeps its status
// and history. Edit the wording there if needed, then re-run ingest and aggregate. A candidate already in
// the file (by "generated_from") is skipped.

import fs from "node:fs";
import path from "node:path";
import { db } from "../lib/db";
import { candidateToFix, type FixCandidates } from "../lib/opportunities";
import { deriveFixId } from "../lib/fixId";

function parseArgs(argv: string[]): Record<string, string> {
  const raw: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      raw[argv[i].slice(2)] = next;
      i++;
    } else {
      raw[argv[i].slice(2)] = "true";
    }
  }
  return raw;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const slug = args.category;
  if (!slug) {
    console.error("Usage: npm run fixes:generate -- --category <slug> [--promote <id>[,<id>...]]");
    process.exit(1);
  }

  const row = db
    .prepare(`SELECT value_json FROM metrics_cache WHERE category = ? AND key = 'fix_candidates'`)
    .get(slug) as { value_json: string } | undefined;
  if (!row) {
    console.error(`No fix candidates for "${slug}". Run "npm run aggregate -- --category ${slug}" first.`);
    process.exit(1);
  }
  const { candidates, n_sessions, generated_at } = JSON.parse(row.value_json) as FixCandidates;

  if (!args.promote) {
    console.log(`${candidates.length} fix candidates for "${slug}" from ${n_sessions} sessions (computed ${generated_at}):\n`);
    for (const c of candidates) {
      const covered = c.covered_by_fix ? `  already covered by fix #${c.covered_by_fix.rank}` : "";
      console.log(`${c.id}`);
      console.log(`  ${c.title}`);
      console.log(
        `  ${c.evidence.n_failed} of ${c.evidence.n_sessions} sessions, ${Math.round(c.impact * 100)}% of the study, ${c.confidence.level} confidence (${c.confidence.score})${covered}\n`
      );
    }
    console.log(`Promote one with: npm run fixes:generate -- --category ${slug} --promote <id>`);
    return;
  }

  const wanted = args.promote.split(",").map((id) => id.trim()).filter(Boolean);
  const unknown = wanted.filter((id) => !candidates.some((c) => c.id === id));
  if (unknown.length > 0) {
    console.error(`Not a current candidate: ${unknown.join(", ")}. List them without --promote.`);
    process.exit(1);
  }

  const fixesPath = path.join(process.cwd(), "data", "fixes", `${slug}.json`);
  const fixes = fs.existsSync(fixesPath)
    ? (JSON.parse(fs.readFileSync(fixesPath, "utf-8")) as { id?: string; rank: number; generated_from?: string }[])
    : [];
  let rank = fixes.reduce((max, f) => Math.max(max, f.rank), 0);
  let added = 0;
  for (const id of wanted) {
    if (fixes.some((f) => f.generated_from === id)) {
      console.log(`  skipped ${id}: already in data/fixes/${slug}.json`);
      continue;
    }
    const fix = candidateToFix(candidates.find((c) => c.id === id)!, ++rank);
    fixes.push({ id: deriveFixId(slug, fix.title), ...fix });
    added++;
    console.log(`  added ${id} as fix #${rank}`);
  }
  if (added === 0) return;
  fs.writeFileSync(fixesPath, JSON.stringify(fixes, null, 2) + "\n");
  console.log(`\nWrote data/fixes/${slug}.json. Review the wording, then run ingest and aggregate for "${slug}".`);
}

main();
