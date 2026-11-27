// Shared by the coding-agent runners for --profile runs (CM-04).
//
// Profile sessions are kept apart from the normal ones: they go to
// data/profile-sessions/<category>/, which ingest never reads, so Overview,
// Sessions and the other pages keep counting only runs with no profile.
// scripts/aggregate.ts reads them for the "stack_profiles" metric.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { profileWorkspaceFiles, type StackProfile } from "../lib/stackProfiles";

/** Writes the profile's project folder to a fresh temp directory and returns its path. */
export function createProfileWorkspace(profile: StackProfile, prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-${profile.id}-`));
  for (const [rel, contents] of Object.entries(profileWorkspaceFiles(profile))) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, contents);
  }
  return dir;
}

export function profileSessionDir(category: string): string {
  return path.join(process.cwd(), "data", "profile-sessions", category);
}

/** Where a session file goes: the profile folder when it ran under a profile, else data/sessions as before. */
export function sessionOutDir(category: string, profile: StackProfile | null): string {
  return profile ? profileSessionDir(category) : path.join(process.cwd(), "data", "sessions", category);
}

/** Where a run record goes; profile runs stay out of data/runs so ingest doesn't list them as empty runs. */
export function runOutDir(category: string, profiled: boolean): string {
  return profiled ? path.join(profileSessionDir(category), "runs") : path.join(process.cwd(), "data", "runs", category);
}
