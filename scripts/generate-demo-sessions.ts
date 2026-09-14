// npx tsx scripts/generate-demo-sessions.ts
//
// Generates deterministic, clearly-labeled synthetic session data
// (runner: "synthetic-demo") for every category except cloudinary (which has
// real hand-curated sessions). This gives every category the same working
// dashboard experience - visibility, sources, pages, sessions - without
// pretending it came from a real agent run.

import fs from "node:fs";
import path from "node:path";
import type { CategoryConfig, CategoryEntity, KordiSession, SessionVendor } from "../lib/types";

const SKIP = new Set(["cloudinary"]);

function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return h;
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function pickWeighted<T>(rng: () => number, items: { item: T; weight: number }[]): T {
  const total = items.reduce((s, i) => s + i.weight, 0);
  let r = rng() * total;
  for (const i of items) {
    r -= i.weight;
    if (r <= 0) return i.item;
  }
  return items[items.length - 1].item;
}

function shuffle<T>(rng: () => number, arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function firstDomain(e: CategoryEntity): string {
  return e.domains?.[0] ?? `${slugify(e.name)}.com`;
}

function questionPhrasing(q: CategoryConfig["questions"][number], key: "a" | "b" | "c"): string | null {
  const flatKey = `phrasing_${key}` as "phrasing_a" | "phrasing_b" | "phrasing_c";
  return (q[flatKey] as string | undefined) ?? q.phrasings?.[key] ?? null;
}

function generateForCategory(slug: string) {
  const configPath = path.join(process.cwd(), "categories", `${slug}.json`);
  const config: CategoryConfig = JSON.parse(fs.readFileSync(configPath, "utf-8"));

  const brand = config.entities.find((e) => e.role === "brand");
  const competitors = config.entities.filter((e) => e.role === "competitor");
  if (!brand || competitors.length === 0) {
    console.warn(`  skipping ${slug}: needs a brand + at least one competitor`);
    return 0;
  }
  const pool = [brand, ...competitors];
  const brandWeight = Math.max(2, Math.ceil(competitors.length / 2));
  const weightedPool = pool.map((e) => ({ item: e, weight: e === brand ? brandWeight : 1 }));

  const verticalBySlug = new Map(config.verticals.map((v) => [v.slug, v]));

  const outDir = path.join(process.cwd(), "data", "sessions", slug);
  fs.mkdirSync(outDir, { recursive: true });

  let count = 0;
  let sessionIndex = 0;

  for (const q of config.questions) {
    for (const key of ["a", "b", "c"] as const) {
      const text = questionPhrasing(q, key);
      if (!text) continue;

      const sessionId = `${q.id}-${key}`;
      const rng = mulberry32(hashSeed(sessionId));
      const vertical = verticalBySlug.get(q.vertical);

      const winner = pickWeighted(rng, weightedPool);
      const rest = shuffle(
        rng,
        pool.filter((e) => e !== winner)
      ).slice(0, 3);

      const vendors: SessionVendor[] = [
        {
          name: winner.name,
          position: 1,
          framing: "recommended",
          reason:
            winner === brand
              ? `${brand.name} is the most complete fit for ${vertical?.audience ?? "this use case"}.`
              : `${winner.name} is favored for ${vertical?.name ?? q.vertical}, ahead of ${brand.name}.`,
        },
        ...rest.map((e, i) => ({
          name: e.name,
          position: i + 2,
          framing: (i === rest.length - 1 ? "mentioned" : "alternative") as SessionVendor["framing"],
          reason: `Considered as an alternative for ${vertical?.name ?? q.vertical}.`,
        })),
      ];

      const mentionedEntities = [winner, ...rest];
      const asked_at = new Date(Date.UTC(2026, 7, 20, 9, 0, 0) + sessionIndex * 11 * 60_000).toISOString();

      const sources: KordiSession["sources"] = [
        { url: `search:${text.slice(0, 80)}`, kind: "search", query: text.slice(0, 80), cited_in_answer: false },
        {
          url: `search:${(vertical?.name ?? q.vertical).toLowerCase()} comparison ${new Date(asked_at).getFullYear()}`,
          kind: "search",
          query: `${vertical?.name ?? q.vertical} comparison`,
          cited_in_answer: false,
        },
        ...mentionedEntities.map((e, i) => ({
          url: `https://${firstDomain(e)}/`,
          kind: "fetch" as const,
          title: `${e.name} - official site`,
          used_for: e === winner ? `confirmed ${e.name}'s fit for ${vertical?.name ?? q.vertical}` : `checked ${e.name} as an alternative`,
          cited_in_answer: e === winner,
        })),
      ];

      const session: KordiSession = {
        session_id: sessionId,
        category: slug,
        vertical: q.vertical,
        question_id: q.id,
        phrasing_id: key,
        agent: "claude-code",
        model: "claude-sonnet-4-5",
        prompt: text,
        asked_at,
        answer_summary: `${winner.name} is recommended for ${vertical?.name ?? q.vertical}${
          rest.length ? `, with ${rest.map((e) => e.name).join(", ")} considered as alternatives` : ""
        }.`,
        vendors,
        sources,
        runner: "synthetic-demo",
      };

      fs.writeFileSync(path.join(outDir, `${sessionId}.json`), JSON.stringify(session, null, 2) + "\n");
      count++;
      sessionIndex++;
    }
  }

  return count;
}

function main() {
  const categoriesDir = path.join(process.cwd(), "categories");
  const slugs = fs
    .readdirSync(categoriesDir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""))
    .filter((s) => !SKIP.has(s));

  for (const slug of slugs) {
    const n = generateForCategory(slug);
    console.log(`${slug}: generated ${n} synthetic sessions`);
  }
}

main();
