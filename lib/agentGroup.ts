// Which group of agents a dashboard view is scoped to. Pure helpers so the
// sidebar (client) and the pages (server) resolve the `group` URL param the
// same way.
import { AGENT_REGISTRY, CODING_AGENT_REGISTRY, type AgentTier } from "./agents";
import type { AuthSession } from "./auth/types";

export const GROUP_COOKIE = "aq_group";

/** Whether AI models are shown at all. Off since 17 Dec (the move to coding agents
 *  only): nobody, staff included, sees the AI models view or the Coding agents /
 *  AI models switch unless NEXT_PUBLIC_SHOW_AI_MODELS is "1". With it on, staff see
 *  them and clients only when an admin switches them on (ADM-05, SC-13). */
export const AI_MODELS_VISIBLE = process.env.NEXT_PUBLIC_SHOW_AI_MODELS === "1";

export const GROUP_LABELS: Record<AgentTier, string> = {
  "coding-agent": "Coding agents",
  model: "AI models",
};

/** Cache-key prefix under which aggregate.ts writes each group's metrics. */
export function groupCachePrefix(group: AgentTier): string {
  return `${group}:`;
}

/** Groups this session may view: both for admin/team (and the public
 *  sample), otherwise only groups with at least one assigned agent. */
export function availableGroups(session: AuthSession | null, aiModels: boolean = AI_MODELS_VISIBLE): AgentTier[] {
  if (!aiModels) return ["coding-agent"];
  if (!session || session.role !== "client") return ["coding-agent", "model"];
  const granted = new Set(session.allowedAgents ?? []);
  const out: AgentTier[] = [];
  if (CODING_AGENT_REGISTRY.some((a) => granted.has(a.id))) out.push("coding-agent");
  if (AGENT_REGISTRY.some((a) => granted.has(a.id))) out.push("model");
  return out;
}

/** The requested group if allowed, else the first allowed one (coding agents first). */
export function pickGroup(requested: string | null | undefined, session: AuthSession | null, aiModels: boolean = AI_MODELS_VISIBLE): AgentTier {
  const available = availableGroups(session, aiModels);
  if (requested === "coding-agent" || requested === "model") {
    if (available.includes(requested)) return requested;
  }
  return available[0] ?? "coding-agent";
}
