// Registry of known AI coding agents this product can track. Only sessions
// with a matching `agent` value in metrics_cache actually have data — the
// rest render as "no data yet" until real (or synthetic) sessions exist for
// them. Keep this list in sync with lib/types.ts's AgentName union.

export interface AgentInfo {
  id: string;
  label: string;
  vendor: string;
}

export const AGENT_REGISTRY: AgentInfo[] = [
  { id: "claude-code", label: "Claude Code", vendor: "Anthropic" },
  { id: "codex", label: "Codex CLI", vendor: "OpenAI" },
  { id: "copilot-cli", label: "GitHub Copilot", vendor: "Microsoft / GitHub" },
  { id: "cursor", label: "Cursor", vendor: "Anysphere" },
  { id: "antigravity", label: "Antigravity", vendor: "Google" },
  { id: "gemini-cli", label: "Gemini CLI", vendor: "Google" },
  { id: "windsurf", label: "Windsurf", vendor: "Codeium" },
  { id: "amazon-q", label: "Amazon Q Developer", vendor: "AWS" },
  { id: "cline", label: "Cline", vendor: "Open source" },
  { id: "aider", label: "Aider", vendor: "Open source" },
  { id: "replit-agent", label: "Replit Agent", vendor: "Replit" },
  { id: "devin", label: "Devin", vendor: "Cognition" },
];

export function getAgentInfo(id: string): AgentInfo {
  return AGENT_REGISTRY.find((a) => a.id === id) ?? { id, label: id, vendor: "" };
}
