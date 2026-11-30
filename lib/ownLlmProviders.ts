// The LLM providers a client can connect under "Your own LLM" (Connect
// Tools, and "Put an agent on it" on a fix). Plain data with no server
// imports, so the connect forms in the browser can use it too; lib/llm.ts
// does the calling.

export type OwnLlmProvider = "openrouter" | "openai" | "anthropic" | "gemini";

export interface OwnLlmProviderInfo {
  id: OwnLlmProvider;
  label: string;
  keyPlaceholder: string;
  /** Where the client gets a key, shown under the form. */
  keyUrl: string;
  /** Model used when the client leaves the model field empty; null = they must name one. */
  defaultModel: string | null;
  modelPlaceholder: string;
}

export const OWN_LLM_PROVIDERS: Record<OwnLlmProvider, OwnLlmProviderInfo> = {
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    keyPlaceholder: "sk-or-v1-…",
    keyUrl: "openrouter.ai/keys",
    defaultModel: "openai/gpt-5.4-mini",
    modelPlaceholder: "Optional, e.g. openai/gpt-5.4-mini",
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    keyPlaceholder: "sk-…",
    keyUrl: "platform.openai.com/api-keys",
    defaultModel: "gpt-5.4-mini",
    modelPlaceholder: "Optional, e.g. gpt-5.4-mini",
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic (Claude)",
    keyPlaceholder: "sk-ant-…",
    keyUrl: "platform.claude.com/settings/keys",
    defaultModel: "claude-opus-5-5",
    modelPlaceholder: "Optional, e.g. claude-opus-5-5",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    keyPlaceholder: "AIza…",
    keyUrl: "aistudio.google.com/apikey",
    defaultModel: null,
    modelPlaceholder: "Model name from your Gemini account",
  },
};

export const OWN_LLM_PROVIDER_IDS = Object.keys(OWN_LLM_PROVIDERS) as OwnLlmProvider[];

export function isOwnLlmProvider(value: unknown): value is OwnLlmProvider {
  return typeof value === "string" && value in OWN_LLM_PROVIDERS;
}
