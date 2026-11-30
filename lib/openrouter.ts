// OpenRouter settings. The platform's own chat and fix calls run on
// OpenRouter's OpenAI-compatible API with OPENROUTER_API_KEY (see
// docs/CLOUDFLARE-DEPLOY.md); a client's own LLM can be OpenRouter, OpenAI,
// Anthropic or Gemini. The calling lives in lib/llm.ts. runner/run.ts's
// Claude Agent SDK is a separate concern with its own ANTHROPIC_API_KEY.

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/** Allowed OpenRouter models for this app, keyed by the slug sent to the
 *  API. Keep in sync with lib/agents.ts's AGENT_REGISTRY. */
export const OPENROUTER_MODELS = {
  "deepseek-v4-flash": "deepseek/deepseek-v4-flash",
  "gpt-5.4-nano": "openai/gpt-5.4-nano",
  "gpt-5.4-mini": "openai/gpt-5.4-mini",
  "gpt-5.6-luna": "openai/gpt-5.6-luna",
  sonar: "perplexity/sonar",
  "gpt-5.6-terra": "openai/gpt-5.6-terra",
  "claude-haiku-4.5": "anthropic/claude-haiku-4.5",
  "grok-4.3": "x-ai/grok-4.3",
} as const;

export const DEFAULT_OPENROUTER_MODEL = OPENROUTER_MODELS["gpt-5.4-mini"];
