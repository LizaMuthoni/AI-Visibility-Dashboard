// Registry of tracked AI models this product can track, surfaced via
// OpenRouter (see lib/openrouter.ts). Only sessions with a matching `agent`
// value in metrics_cache actually have data - the rest render as "no data
// yet" until real sessions exist for them. Keep `id` values
// in sync with the keys used in lib/openrouter.ts's OPENROUTER_MODELS.

export interface AgentInfo {
  id: string;
  label: string;
  vendor: string;
}

export type AgentTier = "coding-agent" | "model";

/** Real coding-agent products, each run through its own runtime. Ids differ
 *  from the legacy "claude-code"/"codex" ids, whose sessions are legacy
 *  subagent runs or untagged OpenRouter runs and must not be credited to the real products. */
export const CODING_AGENT_REGISTRY: AgentInfo[] = [
  { id: "claude-code-sdk", label: "Claude Code", vendor: "Anthropic" },
  { id: "codex-cli", label: "Codex", vendor: "OpenAI" },
  { id: "gemini-cli", label: "Gemini CLI", vendor: "Google" },
  { id: "cursor", label: "Cursor", vendor: "Anysphere" },
];

/** AI models run through OpenRouter, prompted to act as a coding assistant. */
export const AGENT_REGISTRY: AgentInfo[] = [
  { id: "deepseek-v4-flash", label: "Deepseek V4 Flash", vendor: "DeepSeek" },
  { id: "gpt-5.4-nano", label: "GPT-5.4 Nano", vendor: "OpenAI" },
  { id: "gpt-5.4-mini", label: "GPT-5.4 Mini", vendor: "OpenAI" },
  { id: "gpt-5.6-luna", label: "GPT-5.6 Luna", vendor: "OpenAI" },
  { id: "sonar", label: "Sonar", vendor: "Perplexity" },
  { id: "gpt-5.6-terra", label: "GPT-5.6 Terra", vendor: "OpenAI" },
  { id: "claude-haiku-4.5", label: "Claude Haiku 4.5", vendor: "Anthropic" },
  { id: "grok-4.3", label: "Grok 4.3", vendor: "xAI" },
];

/** Every id an admin can grant to a client, across both tiers. */
export const ALL_TRACKED_AGENTS: AgentInfo[] = [...CODING_AGENT_REGISTRY, ...AGENT_REGISTRY];

/** Legacy "claude-code" sessions are real Claude Code subagent runs, so they count with the coding agents. */
const LEGACY_CODING_AGENT_IDS = new Set(["claude-code"]);

export function getAgentTier(id: string): AgentTier {
  return CODING_AGENT_REGISTRY.some((a) => a.id === id) || LEGACY_CODING_AGENT_IDS.has(id) ? "coding-agent" : "model";
}

export function getAgentInfo(id: string): AgentInfo {
  return ALL_TRACKED_AGENTS.find((a) => a.id === id) ?? KNOWN_NON_TRACKED_AGENTS[id] ?? { id, label: id, vendor: "" };
}

/** Earlier sessions predate the OpenRouter-only studies. "claude-code" runs
 *  were recorded with Claude Code subagents; "codex" is the id an untagged
 *  OpenRouter run was filed under before run-openai.ts took an explicit
 *  --agent flag, not the Codex CLI. Their data is kept and labelled as legacy. */
const KNOWN_NON_TRACKED_AGENTS: Record<string, AgentInfo> = {
  "claude-code": { id: "claude-code", label: "Claude Code subagent (legacy run)", vendor: "Anthropic" },
  codex: { id: "codex", label: "Untagged OpenRouter model (legacy run)", vendor: "OpenAI" },
};

/** Friendly label for the harness/tool that actually executed a session
 *  (session.runner) - distinct from the agent/model identity itself. */
export function getRunnerLabel(runner: string): string {
  const known: Record<string, string> = {
    "claude-code": "Claude Code subagent (legacy)",
    "openai-sdk": "OpenAI SDK (OpenRouter)",
    "agent-sdk": "Claude Agent SDK (Claude Code runtime)",
    "codex-cli": "Codex CLI",
    "gemini-cli": "Gemini CLI",
    cursor: "Cursor Cloud Agents",
    "cowork-subagent": "Claude Code subagent via Cowork (legacy)",
    codex: "Codex CLI (legacy)",
  };
  return known[runner] ?? runner;
}

