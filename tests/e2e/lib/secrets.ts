// Secret-leak scanner (B10). Every API response and captured log line is
// appended to the capture file; scanCaptures() reports hits with redaction.
import fs from "node:fs";
import path from "node:path";
import { knownSecretValues } from "./env";

export const ARTIFACT_DIR = path.join(import.meta.dirname, "..", ".artifacts");
const CAPTURE_FILE = path.join(ARTIFACT_DIR, "captures.jsonl");

const PATTERNS: Array<[string, RegExp]> = [
  ["assistant token", /\basq_[0-9a-f]{32,}\b/],
  ["ciphertext", /asqenc:v1:[A-Za-z0-9+/=]{16,}/],
  ["GitHub token", /\b(ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/],
  ["Slack token", /\bxox[abpors]-[A-Za-z0-9-]{10,}\b/],
  ["Slack webhook", /hooks\.slack\.com\/services\/[A-Za-z0-9/]+/],
  ["Airtable PAT", /\bpat[A-Za-z0-9]{14}\.[a-f0-9]{40,}\b/],
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{20,}\b/],
  ["OpenRouter/OpenAI key", /\bsk-(or-v1-)?[A-Za-z0-9_-]{30,}\b/],
  ["Resend key", /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{8,}\b/],
  ["Google secret", /\bGOCSPX-[A-Za-z0-9_-]{20,}\b|\bya29\.[A-Za-z0-9_-]{20,}/],
  ["JWT", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["token hash field", /"token_hash"\s*:/],
  ["secret field", /"(access_token|refresh_token|client_secret)"\s*:\s*"[^"]{8,}"/],
];

export function capture(source: string, text: string): void {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  fs.appendFileSync(CAPTURE_FILE, JSON.stringify({ at: new Date().toISOString(), source, text }) + "\n");
}

export function redact(text: string): string {
  let out = text;
  for (const secret of knownSecretValues()) out = out.split(secret).join("[REDACTED]");
  for (const [, pattern] of PATTERNS) out = out.replace(new RegExp(pattern.source, "g"), (m) => `${m.slice(0, 6)}…[REDACTED]`);
  return out;
}

export interface LeakHit { source: string; kind: string; excerpt: string }

/** `allow` lets a test exempt a response it expects to contain a secret
 *  (e.g. the one-time MCP token issuance response). */
export function scanCaptures(allow: (source: string) => boolean = () => false): LeakHit[] {
  if (!fs.existsSync(CAPTURE_FILE)) return [];
  const secrets = knownSecretValues();
  const hits: LeakHit[] = [];
  for (const line of fs.readFileSync(CAPTURE_FILE, "utf-8").split("\n").filter(Boolean)) {
    const { source, text } = JSON.parse(line) as { source: string; text: string };
    if (allow(source)) continue;
    for (const secret of secrets) {
      if (text.includes(secret)) hits.push({ source, kind: "known .env.staging secret", excerpt: redact(text.slice(0, 200)) });
    }
    for (const [kind, pattern] of PATTERNS) {
      const m = text.match(pattern);
      if (m) hits.push({ source, kind, excerpt: redact(text.slice(Math.max(0, m.index! - 60), m.index! + 80)) });
    }
  }
  return hits;
}
