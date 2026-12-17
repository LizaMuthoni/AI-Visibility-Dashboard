// SC-12: what the Context Manager compares each client by. Josh (16 Dec): "the
// right comparison depends on what each client wants to compare. It may not be
// cloud." AppsFlyer, Uploadcare and Cognee compare by framework, using setups
// made only for them (lib/stackProfiles.ts, `clients`); Clay by the CRM the
// team uses.

import type { GroupBy } from "./profileGroups";

const BY_CLIENT: Record<string, GroupBy[]> = {
  canva: ["suite", "size"],
  asana: ["suite", "size"],
  aws: ["cloud"],
  cloudinary: ["cloud", "language"],
  groundcover: ["cloud", "size"],
  docker: ["devices"],
  transloadit: ["language"],
  clay: ["crm", "size"],
  appsflyer: ["framework", "size"],
  uploadcare: ["framework"],
  cognee: ["framework"],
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
