/** Results per model for one coding agent (JA-06): the same agent can run on
 *  several models and providers, e.g. Claude Code on Opus or Sonnet, and the
 *  brand can be installed more on one than another.
 *
 *  Pure functions only - components/AgentTierPage.tsx passes the agent's
 *  sessions from getSessionsList. */

import { considered } from "./outcomes";

/** A model's rates are called out as early numbers below this many sessions. */
export const MIN_MODEL_SESSIONS = 20;

/** Sessions with no model recorded are grouped under this name. */
export const UNKNOWN_MODEL = "Unknown model";

export interface ModelSessionInput {
  model: string | null;
  /** The agent chose the brand as the product to install. */
  brand_installed: boolean;
  /** The brand is named anywhere in the answer. */
  brand_mentioned: boolean;
  /** Name of the product installed (the tracked product's name when it matched one); null = nothing installed. */
  winner: string | null;
}

export interface ModelResult {
  model: string;
  provider: string;
  n_sessions: number;
  /** n_sessions >= MIN_MODEL_SESSIONS. */
  enough: boolean;
  installed_pct: number;
  considered_pct: number;
  not_considered_pct: number;
  /** Installed most often on this model, when anything was. */
  top_install: { name: string; pct: number } | null;
}

// OpenRouter-style ids carry the provider: "anthropic/claude-sonnet-4.5".
const PROVIDER_NAMES: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  "google-vertex": "Google Vertex",
  bedrock: "Amazon Bedrock",
  "amazon-bedrock": "Amazon Bedrock",
  azure: "Azure OpenAI",
  openrouter: "OpenRouter",
  deepseek: "DeepSeek",
  "x-ai": "xAI",
};

/** The provider behind a model: the prefix of a "provider/model" id, else the agent's own vendor. */
export function providerOf(model: string, agentVendor: string): string {
  const slash = model.indexOf("/");
  if (slash > 0) {
    const prefix = model.slice(0, slash).toLowerCase();
    return PROVIDER_NAMES[prefix] ?? prefix;
  }
  return agentVendor || "Unknown";
}

/** One row per model, most sessions first. */
export function computeModelResults(sessions: ModelSessionInput[], agentVendor: string): ModelResult[] {
  const byModel = new Map<string, ModelSessionInput[]>();
  for (const s of sessions) {
    const model = s.model?.trim() || UNKNOWN_MODEL;
    if (!byModel.has(model)) byModel.set(model, []);
    byModel.get(model)!.push(s);
  }

  return [...byModel.entries()]
    .map(([model, list]) => {
      const n = list.length;
      const installed = list.filter((s) => s.brand_installed).length / n;
      const mentioned = list.filter((s) => s.brand_mentioned || s.brand_installed).length / n;
      const wins = new Map<string, number>();
      for (const s of list) if (s.winner) wins.set(s.winner, (wins.get(s.winner) ?? 0) + 1);
      const top = [...wins.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      return {
        model,
        provider: model === UNKNOWN_MODEL ? agentVendor || "Unknown" : providerOf(model, agentVendor),
        n_sessions: n,
        enough: n >= MIN_MODEL_SESSIONS,
        installed_pct: installed,
        considered_pct: considered(mentioned, installed),
        not_considered_pct: 1 - mentioned,
        top_install: top ? { name: top[0], pct: top[1] / n } : null,
      };
    })
    .sort((a, b) => b.n_sessions - a.n_sessions || a.model.localeCompare(b.model));
}
