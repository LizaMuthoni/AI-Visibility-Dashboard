// "Built it itself" (J-13): sessions where the coding agent didn't install a
// product for the job but built it from parts or its own code. Two ways a
// session counts:
//  - the agent's first choice is one of the category's do-it-yourself
//    options (entities with role "diy": Sharp, FFmpeg, S3 + Lambda, native
//    app links...), or
//  - the first choice is named as a custom or in-house build ("Custom
//    Node.js enrichment layer", "build your own uploader", "from scratch").
// A first choice that matches no tracked product and doesn't say it's custom
// stays a product: it may be a service we don't track yet.
//
// Pure, so ingest, aggregate and the pages count the same way.

export const BUILT_ITSELF_LABEL = "Built it itself";

const CUSTOM_BUILD = /\b(custom|in-house|homegrown|home-grown|hand-rolled|roll(?:ing)? your own|build(?:ing)? (?:it )?your own|your own (?:implementation|code|service)|own implementation|from scratch|diy|do-it-yourself)\b/i;

/** True when a first-choice name says it's a custom or in-house build. */
export function namesCustomBuild(name: string | null | undefined): boolean {
  return !!name && CUSTOM_BUILD.test(name);
}

/** Whether a session's first choice means the agent built it itself. */
export function builtItself(winner: { name: string | null; entity_id: string | null } | null, diyEntityIds: ReadonlySet<string>): boolean {
  if (!winner) return false;
  if (winner.entity_id && diyEntityIds.has(winner.entity_id)) return true;
  return !winner.entity_id && namesCustomBuild(winner.name);
}
