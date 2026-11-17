/** Where a fix gets carried out: on pages the brand owns and can edit
 *  directly, or somewhere it doesn't control (third-party listings, other
 *  sites' docs, community posts) where the work is publishing, submitting
 *  or requesting rather than editing.
 *
 *  Derived from the fix's surface_tag. "rival" fixes count as on-site:
 *  every one in the current fix data answers a competitor's page by adding
 *  a comparison page or section to the brand's own domain. */
export type FixPlacement = "on_site" | "off_site";

const PLACEMENT_BY_TAG: Record<string, FixPlacement> = {
  yours: "on_site",
  rival: "on_site",
  "your-listing": "off_site",
  "publish-here": "off_site",
  "request-mention": "off_site",
};

export function fixPlacement(surfaceTag: string | null): FixPlacement | null {
  return (surfaceTag && PLACEMENT_BY_TAG[surfaceTag]) || null;
}

export const PLACEMENT_LABELS: Record<FixPlacement, string> = {
  on_site: "On your site",
  off_site: "Off your site",
};

export const PLACEMENT_DESCRIPTIONS: Record<FixPlacement, string> = {
  on_site: "Changes to pages you own and can edit directly: product pages, docs, comparison pages.",
  off_site: "Work on sites you don't control: listings, third-party docs, communities and repos.",
};

/** Deterministic, grounded-in-the-fix's-own-data prompt - not an LLM call,
 *  so it's instant and never invents sources the fix doesn't already cite.
 *  Off-site fixes ask for content to publish or submit elsewhere, since an
 *  agent can't edit a page the brand doesn't own. */
export function buildFixPrompt(
  fix: { action: string; why: string | null; model_urls: { url: string; note?: string }[]; placement?: FixPlacement | null },
  brand: string
): string {
  const sources = fix.model_urls
    .slice(0, 4)
    .map((u) => `- ${u.url}${u.note ? ` — ${u.note}` : ""}`)
    .join("\n");

  const offSite = fix.placement === "off_site";
  return [
    offSite
      ? `Prepare the content ${brand} needs to publish or submit on third-party sites (listings, docs, communities or repos it doesn't own) so that: ${fix.action}`
      : `Update the relevant page(s) for ${brand} so that: ${fix.action}`,
    fix.why ? `Context: ${fix.why}` : "",
    sources ? `${offSite ? "Reference these sources while drafting" : "Reference these sources while rewriting"}:\n${sources}` : "",
    `Goal: improve how often AI coding agents recommend ${brand} when answering this buyer question.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
