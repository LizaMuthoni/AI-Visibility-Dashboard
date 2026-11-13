// Registry of everything the e2e run creates, so cleanup can remove it
// (or keep it as report evidence). Persisted across reruns.
import fs from "node:fs";
import path from "node:path";
import { ARTIFACT_DIR } from "./secrets";

const REGISTRY = path.join(ARTIFACT_DIR, "created.json");

export interface CreatedItem {
  kind: "run" | "session_file" | "action_request" | "airtable_record" | "github_issue" | "issued_token" | "auth_user" | "spreadsheet" | "slack_message" | "local_commit" | "other";
  id: string;
  scenario: string;
  keepAsEvidence?: boolean;
  note?: string;
}

function read(): CreatedItem[] {
  return fs.existsSync(REGISTRY) ? (JSON.parse(fs.readFileSync(REGISTRY, "utf-8")) as CreatedItem[]) : [];
}

export function recordCreated(item: CreatedItem): void {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const items = read().filter((i) => !(i.kind === item.kind && i.id === item.id));
  items.push(item);
  fs.writeFileSync(REGISTRY, JSON.stringify(items, null, 2));
}

export function createdItems(): CreatedItem[] {
  return read();
}
