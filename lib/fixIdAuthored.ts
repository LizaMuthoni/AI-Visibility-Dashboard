// Reads fix ids pinned in the authored data files. Local scripts only (needs the
// filesystem); the Worker derives ids instead.
import fs from "node:fs";
import path from "node:path";
import { isFixId } from "./fixId";

/** Pinned ids from data/fixes/<category>.json, keyed by title. Empty when the
 *  file isn't readable. */
export function loadAuthoredFixIds(category: string): Map<string, string> {
  const ids = new Map<string, string>();
  try {
    const file = path.join(process.cwd(), "data", "fixes", `${category}.json`);
    const fixes = JSON.parse(fs.readFileSync(file, "utf-8")) as { title?: string; id?: string }[];
    for (const f of fixes) if (f.title && isFixId(f.id)) ids.set(f.title, f.id);
  } catch {
    // no authored file available
  }
  return ids;
}
