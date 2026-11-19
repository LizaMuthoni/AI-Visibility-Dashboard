// Registry of tracked AI models this product can track, surfaced via
// OpenRouter (see lib/openrouter.ts). Only sessions with a matching `agent`
// value in metrics_cache actually have data - the rest render as "no data
// yet" until real (or synthetic) sessions exist for them. Keep `id` values
// in sync with the keys used in lib/openrouter.ts's OPENROUTER_MODELS.

export interface AgentInfo {
  id: string;
  label: string;
  vendor: string;
}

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

export function getAgentInfo(id: string): AgentInfo {
  return AGENT_REGISTRY.find((a) => a.id === id) ?? KNOWN_NON_TRACKED_AGENTS[id] ?? { id, label: id, vendor: "" };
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
    "cowork-subagent": "Claude Code subagent via Cowork (legacy)",
    codex: "Codex CLI (legacy)",
  };
  return known[runner] ?? runner;
}

