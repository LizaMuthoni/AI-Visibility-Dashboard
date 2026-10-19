// Shared OpenRouter client - all chat/completion calls in this app go
// through OpenRouter's unified, OpenAI-compatible API instead of separate
// Anthropic/OpenAI keys. See docs/CLOUDFLARE-DEPLOY.md for the secret to set
// (OPENROUTER_API_KEY) - ANTHROPIC_API_KEY/OPENAI_API_KEY are retired for
// the dashboard's chat features (runner/run.ts's Claude Agent SDK is a
// separate concern and still needs its own ANTHROPIC_API_KEY).
import OpenAI from "openai";
import { getEnv } from "./env";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/** Allowed OpenRouter models for this app, keyed by the slug sent to the
 *  API. Keep in sync with lib/agents.ts's AGENT_REGISTRY. */
export const OPENROUTER_MODELS = {
  "deepseek-v4-flash": "deepseek/deepseek-v4-flash-0423",
  "gpt-5.4-nano": "openai/gpt-5.4-nano",
  "gpt-5.4-mini": "openai/gpt-5.4-mini",
  "gpt-5.6-luna": "openai/gpt-5.6-luna",
  sonar: "perplexity/sonar",
  "gpt-5.6-terra": "openai/gpt-5.6-terra",
  "claude-haiku-4.5": "anthropic/claude-haiku-4.5",
  "grok-4.3": "x-ai/grok-4.3",
} as const;

export const DEFAULT_OPENROUTER_MODEL = OPENROUTER_MODELS["gpt-5.4-mini"];

export function getOpenRouterClient(): OpenAI {
  return new OpenAI({ apiKey: getEnv("OPENROUTER_API_KEY"), baseURL: OPENROUTER_BASE_URL });
}
