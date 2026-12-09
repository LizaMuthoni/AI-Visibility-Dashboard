/** Connection status per client (ADM-08): whether each tool a client has
 *  connected still works, so the team spots a broken connection before a
 *  route or notification quietly fails.
 *
 *  Each check ends in one of four states. A daily run (lib/connectionChecks.ts)
 *  records them in connection_checks, and the team is emailed when a
 *  connection that was working stops.
 *
 *  Pure functions only. */

export type ConnectionState = "connected" | "expired" | "failing" | "not_set_up";

/** The tools checked for every client, in display order. */
export const CLIENT_CONNECTIONS = [
  { id: "slack", label: "Slack" },
  { id: "google_sheets", label: "Google Sheets" },
  { id: "airtable", label: "Airtable" },
  { id: "own_llm", label: "Own LLM key" },
  { id: "mcp", label: "AgentSq Plugin" },
  { id: "vscode", label: "VS Code" },
] as const;

/** AgentSq's own GitHub token (Refresh data, GitHub issues), checked once for everyone. */
export const PLATFORM_CATEGORY = "__agentsq";
export const PLATFORM_CONNECTIONS = [{ id: "github", label: "AgentSq GitHub (Refresh data, issues)" }] as const;

export interface ConnectionCheck {
  category: string;
  provider: string;
  state: ConnectionState;
  message: string;
  checked_at: string;
}

export const STATE_LABELS: Record<ConnectionState, string> = {
  connected: "Connected",
  expired: "Expired",
  failing: "Failing",
  not_set_up: "Not set up",
};

/** A credential check from lib/actionExecutors.ts: "warn" means the credential
 *  is there and valid as far as can be told without side effects. */
export function fromCredentialCheck(result: { status: "pass" | "warn" | "fail"; message: string }): { state: ConnectionState; message: string } {
  if (result.status === "fail") {
    const expired = /expired|refresh|invalid_auth|token_revoked|rejected the credential/i.test(result.message);
    return { state: expired ? "expired" : "failing", message: result.message };
  }
  return { state: "connected", message: result.message };
}

/** Issued tokens (AgentSq Plugin, VS Code): live if any unrevoked token hasn't expired. */
export function fromIssuedTokens(
  tokens: { provider: string; expires_at: string; revoked_at: string | null }[],
  provider: string,
  now: Date = new Date()
): { state: ConnectionState; message: string } {
  const mine = tokens.filter((t) => t.provider === provider && !t.revoked_at);
  if (mine.length === 0) return { state: "not_set_up", message: "No token issued." };
  const live = mine.filter((t) => Date.parse(t.expires_at) > now.getTime());
  if (live.length > 0) {
    const latest = live.map((t) => t.expires_at).sort().at(-1)!;
    return { state: "connected", message: `Token valid until ${latest.slice(0, 10)}.` };
  }
  const last = mine.map((t) => t.expires_at).sort().at(-1)!;
  return { state: "expired", message: `Every token has expired; the last one on ${last.slice(0, 10)}.` };
}

/** Connections that were working (or new) and now aren't: what the team is told about. */
export function newlyBroken(previous: ConnectionCheck[], current: ConnectionCheck[]): ConnectionCheck[] {
  const before = new Map(previous.map((c) => [`${c.category}:${c.provider}`, c.state]));
  return current.filter((c) => {
    if (c.state !== "failing" && c.state !== "expired") return false;
    const was = before.get(`${c.category}:${c.provider}`);
    return was === undefined || was === "connected";
  });
}

export function connectionLabel(provider: string): string {
  return [...CLIENT_CONNECTIONS, ...PLATFORM_CONNECTIONS].find((c) => c.id === provider)?.label ?? provider;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** The team email for connections that just broke. */
export function brokenConnectionsEmail(broken: ConnectionCheck[], monitoringUrl: string): { subject: string; html: string } {
  const items = broken
    .map((c) => {
      const who = c.category === PLATFORM_CATEGORY ? "AgentSq" : c.category;
      return `<li><strong>${escapeHtml(who)}</strong>: ${escapeHtml(connectionLabel(c.provider))} is ${STATE_LABELS[c.state].toLowerCase()}. ${escapeHtml(c.message)}</li>`;
    })
    .join("");
  return {
    subject: `AgentSq: ${broken.length} connection${broken.length === 1 ? "" : "s"} stopped working`,
    html: `<p>The daily connection check found ${broken.length === 1 ? "a connection" : "connections"} that worked before and now don't:</p><ul>${items}</ul><p><a href="${escapeHtml(monitoringUrl)}">Open Monitoring, Connections</a></p>`,
  };
}
