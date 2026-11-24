// Stable fix identity. A fix's id is pinned in its authored data file
// (data/fixes/<category>.json, "id") so it survives re-ingest, edits to the
// title or text, and new studies. Fixes without a pinned id fall back to an id
// derived from their title: stable across ingests, but it changes if the title
// is edited - ingest warns so the derived id can be pinned.
import { createHash } from "node:crypto";

const ID_PATTERN = /^fx_[0-9a-f]{10}$/;

export function isFixId(value: string | null | undefined): value is string {
  return !!value && ID_PATTERN.test(value);
}

export function deriveFixId(category: string, title: string): string {
  const digest = createHash("sha256").update(`${category}\n${title.trim().toLowerCase()}`).digest("hex");
  return `fx_${digest.slice(0, 10)}`;
}

/** Accepts a stable id, a legacy "category:title" reference, or a bare title. */
export function parseFixReference(value: string): { fixId?: string; title?: string } {
  const v = value.trim();
  if (isFixId(v)) return { fixId: v };
  const legacy = /^[a-z0-9_-]+:(.+)$/.exec(v);
  return { title: legacy ? legacy[1] : v };
}