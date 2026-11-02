import type { FixRow } from "./queries";

/** Picks the fixes most relevant to a dashboard section by keyword overlap
 *  with the fix's own title/action/why text - same lightweight approach as
 *  app/fixes/page.tsx's matchVertical, generalized to any section. Falls
 *  back to the top-ranked fixes overall if nothing matches, so every
 *  section always has something actionable inline instead of being empty. */
export function pickRelevantFixes(fixes: FixRow[], keywords: string[], limit = 2): FixRow[] {
  const scored = fixes.map((f) => {
    const text = `${f.title} ${f.action} ${f.why ?? ""}`.toLowerCase();
    const score = keywords.reduce((n, k) => n + (text.includes(k.toLowerCase()) ? 1 : 0), 0);
    return { f, score };
  });
  const matched = scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.f.rank - b.f.rank)
    .map((s) => s.f);
  if (matched.length > 0) return matched.slice(0, limit);
  return [...fixes].sort((a, b) => a.rank - b.rank).slice(0, limit);
}
