// SC-12: what the Context Manager compares each client by. Josh (16 Dec): "the
// right comparison depends on what each client wants to compare. It may not be
// cloud." Only comparisons today's stack profiles can already answer are set
// here; clients that need new setups (an app framework, a CRM, an AI framework)
// keep the default until those exist.

import type { GroupBy } from "./profileGroups";

const BY_CLIENT: Record<string, GroupBy[]> = {
  canva: ["suite", "size"],
  asana: ["suite", "size"],
  aws: ["cloud"],
  cloudinary: ["cloud", "language"],
  groundcover: ["cloud", "size"],
  docker: ["devices"],
  transloadit: ["language"],
};

const DEFAULT: GroupBy[] = ["cloud", "devices"];

/** The comparisons offered for a client, its main one first. */
export function comparisonsFor(category: string): GroupBy[] {
  return BY_CLIENT[category] ?? DEFAULT;
}

/** Whether a client has its own comparison set, so the page opens on it. */
export function hasClientComparison(category: string): boolean {
  return category in BY_CLIENT;
}
