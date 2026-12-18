// Text generation for chat and fix drafts, on whichever LLM a category uses:
// the client's own (Connect Tools > "Your own LLM": OpenRouter, OpenAI,
// Anthropic or Gemini) or, by default, the platform's: Claude, or the shared
// OpenRouter key where PLATFORM_LLM_CLAUDE says so (kept while OpenRouter is
// being retired).
// Every caller needs plain text in and text out, so this exposes just that.
//
// OpenRouter, OpenAI and Gemini share the OpenAI-style chat completions API
// (Gemini through its OpenAI-compatible endpoint). Anthropic goes through
// the official Anthropic SDK.
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { getEnv } from "./env";
import { DEFAULT_OPENROUTER_MODEL, OPENROUTER_BASE_URL } from "./openrouter";
import { OWN_LLM_PROVIDERS, isOwnLlmProvider, type OwnLlmProvider } from "./ownLlmProviders";

export interface TextRequest {
  system?: string;
  messages: { role: "user" | "assistant"; content: string }[];
  maxTokens: number;
  /** The OpenRouter model the platform would pick; used only when the call
   *  runs through OpenRouter and the client hasn't chosen a model. */
  openRouterModel?: string;
}

export interface TextLlm {
  complete(req: TextRequest): Promise<string>;
  stream(req: TextRequest): AsyncIterable<string>;
}

/** What is saved with a connected own-LLM key (integrations.config_json).
 *  Rows saved before providers existed have no config and mean OpenRouter. */
export interface OwnLlmConfig {
  provider: OwnLlmProvider;
  model: string | null;
}

export function parseOwnLlmConfig(config: Record<string, unknown> | null | undefined): OwnLlmConfig {
  const provider = isOwnLlmProvider(config?.provider) ? config.provider : "openrouter";
  const model = typeof config?.model === "string" && config.model.trim() ? config.model.trim() : null;
  return { provider, model };
}

const OPENAI_COMPATIBLE_BASE_URL: Record<Exclude<OwnLlmProvider, "anthropic">, string> = {
  openrouter: OPENROUTER_BASE_URL,
  openai: "https://api.openai.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai/",
};

/** A client's key, and the platform's own Claude calls, always go to Anthropic
 *  itself, whatever ANTHROPIC_BASE_URL the server has set for other tools. */
const ANTHROPIC_BASE_URL = "https://api.anthropic.com";

/** Claude models that take output_config.effort and server-side fallbacks. */
const CURRENT_CLAUDE_MODELS = new Set(["claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);
/** Chat answers and fix drafts are short; thinking on current Claude models
 *  shares max_tokens with the answer, so leave it room. */
const CLAUDE_MAX_TOKENS = 16000;

function openAiCompatibleClient(provider: Exclude<OwnLlmProvider, "anthropic">, apiKey: string): OpenAI {
  // The SDK's default HTTP transport is unreliable on Cloudflare Workers -
  // use the platform's native fetch, as lib/openrouter.ts does.
  return new OpenAI({ apiKey, baseURL: OPENAI_COMPATIBLE_BASE_URL[provider], fetch: globalThis.fetch });
}

function openAiCompatibleLlm(client: OpenAI, pickModel: (req: TextRequest) => string): TextLlm {
  const messages = (req: TextRequest) => [
    ...(req.system ? [{ role: "system" as const, content: req.system }] : []),
    ...req.messages,
  ];
  return {
    async complete(req) {
      const response = await client.chat.completions.create({ model: pickModel(req), messages: messages(req), max_tokens: req.maxTokens });
      return response.choices[0]?.message?.content ?? "";
    },
    async *stream(req) {
      const stream = await client.chat.completions.create({ model: pickModel(req), messages: messages(req), max_tokens: req.maxTokens, stream: true });
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content ?? "";
        if (delta) yield delta;
      }
    },
  };
}

function claudeParams(model: string, req: TextRequest): Anthropic.Beta.MessageCreateParamsNonStreaming {
  const current = CURRENT_CLAUDE_MODELS.has(model);
  return {
    model,
    max_tokens: Math.max(req.maxTokens, CLAUDE_MAX_TOKENS),
    ...(req.system ? { system: req.system } : {}),
    messages: req.messages,
    // Short chat answers and drafts: low effort keeps them quick, and on a
    // safety refusal the API retries on Anthropic's recommended fallback model.
    ...(current
      ? { output_config: { effort: "low" as const }, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
      : {}),
  };
}

const CLAUDE_REFUSED = "The model declined this request.";

function claudeLlm(client: Anthropic, model: string): TextLlm {
  return {
    async complete(req) {
      const response = await client.beta.messages.create(claudeParams(model, req));
      if (response.stop_reason === "refusal") throw new Error(CLAUDE_REFUSED);
      return response.content.map((block) => (block.type === "text" ? block.text : "")).join("");
    },
    async *stream(req) {
      const stream = client.beta.messages.stream(claudeParams(model, req));
      let wroteText = false;
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          wroteText = true;
          yield event.delta.text;
        }
      }
      const final = await stream.finalMessage();
      if (final.stop_reason === "refusal" && !wroteText) throw new Error(CLAUDE_REFUSED);
    },
  };
}

/** A client's own LLM, from the provider, key and model saved when they connected it. */
export function ownLlm(apiKey: string, config: OwnLlmConfig): TextLlm {
  const model = config.model ?? OWN_LLM_PROVIDERS[config.provider].defaultModel;
  if (config.provider === "anthropic") {
    return claudeLlm(new Anthropic({ apiKey, baseURL: ANTHROPIC_BASE_URL, fetch: globalThis.fetch }), model ?? "claude-opus-5-5");
  }
  const client = openAiCompatibleClient(config.provider, apiKey);
  if (config.provider === "openrouter") {
    // An OpenRouter key works with the platform's own model choices, unless the client named one.
    return openAiCompatibleLlm(client, (req) => config.model ?? req.openRouterModel ?? DEFAULT_OPENROUTER_MODEL);
  }
  if (!model) throw new Error(`No model saved for this ${OWN_LLM_PROVIDERS[config.provider].label} key. Reconnect it and name a model.`);
  return openAiCompatibleLlm(client, () => model);
}

export type PlatformLlmProvider = "openrouter" | "claude";

/** The platform's Claude model; PLATFORM_CLAUDE_MODEL overrides it. */
export const DEFAULT_PLATFORM_CLAUDE_MODEL = "claude-opus-5-5";

/** Which platform LLM a category uses. PLATFORM_LLM_CLAUDE unset or "all"
 *  means Claude for every category; "none" means OpenRouter for every
 *  category; a comma list of category slugs means Claude for those only. */
export function platformLlmProvider(category?: string): PlatformLlmProvider {
  const raw = (getEnv("PLATFORM_LLM_CLAUDE") ?? "").trim();
  if (!raw || raw === "all") return "claude";
  if (raw === "none") return "openrouter";
  const slugs = raw.split(",").map((s) => s.trim()).filter(Boolean);
  return category && slugs.includes(category) ? "claude" : "openrouter";
}

/** Why the platform LLM for this category can't run, or null when its key is set. */
export function platformLlmMissingKey(category?: string): string | null {
  const key = platformLlmProvider(category) === "claude" ? "ANTHROPIC_API_KEY" : "OPENROUTER_API_KEY";
  return getEnv(key) ? null : `${key} is not configured on the server.`;
}

/** The platform's shared key: Claude, or OpenRouter where PLATFORM_LLM_CLAUDE leaves a category on it. */
export function platformLlm(category?: string): TextLlm {
  if (platformLlmProvider(category) === "claude") {
    const client = new Anthropic({ apiKey: getEnv("ANTHROPIC_API_KEY") ?? "", baseURL: ANTHROPIC_BASE_URL, fetch: globalThis.fetch });
    return claudeLlm(client, getEnv("PLATFORM_CLAUDE_MODEL")?.trim() || DEFAULT_PLATFORM_CLAUDE_MODEL);
  }
  const client = openAiCompatibleClient("openrouter", getEnv("OPENROUTER_API_KEY") ?? "");
  return openAiCompatibleLlm(client, (req) => req.openRouterModel ?? DEFAULT_OPENROUTER_MODEL);
}

/** The category's own LLM if it connected one, else the platform's. */
export async function getTextLlmForCategory(category: string): Promise<TextLlm> {
  if (getEnv("SUPABASE_URL") && getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    try {
      const { getIntegrationAccessToken, listConnectedProviders } = await import("./supabase");
      const ownKey = await getIntegrationAccessToken(category, "own_llm");
      if (ownKey) {
        const connected = await listConnectedProviders(category);
        return ownLlm(ownKey, parseOwnLlmConfig(connected.own_llm?.config));
      }
    } catch {
      // Fall through to the platform's shared key.
    }
  }
  return platformLlm(category);
}

/** Checks a key with its provider before it is saved, and settles the model:
 *  the one the client named (if the provider lists it) or the provider's
 *  default. Returns a message the client can act on when it fails. */
export async function verifyOwnLlmKey(
  provider: OwnLlmProvider,
  apiKey: string,
  requestedModel: string | null
): Promise<{ ok: true; model: string | null } | { ok: false; error: string }> {
  const info = OWN_LLM_PROVIDERS[provider];
  const model = requestedModel?.trim() || info.defaultModel;
  if (!model) return { ok: false, error: `Name the ${info.label} model to use.` };

  let available: string[];
  try {
    available = await listModels(provider, apiKey);
  } catch (err) {
    const status =
      err instanceof Anthropic.APIError ? err.status : err instanceof OpenAI.APIError ? err.status : undefined;
    if (status === 401 || status === 403) return { ok: false, error: `${info.label} didn't accept that key. Check it and try again.` };
    return { ok: false, error: `Couldn't reach ${info.label} to check the key. Try again in a moment.` };
  }

  const bare = (id: string) => id.replace(/^models\//, "");
  if (!available.some((id) => bare(id) === bare(model))) {
    return { ok: false, error: `${info.label} doesn't list a model called "${model}" for this key.` };
  }
  // OpenRouter without a named model follows the platform's choices per request.
  return { ok: true, model: provider === "openrouter" && !requestedModel?.trim() ? null : bare(model) };
}

async function listModels(provider: OwnLlmProvider, apiKey: string): Promise<string[]> {
  if (provider === "anthropic") {
    const client = new Anthropic({ apiKey, baseURL: ANTHROPIC_BASE_URL, fetch: globalThis.fetch });
    const ids: string[] = [];
    for await (const m of client.models.list()) ids.push(m.id);
    return ids;
  }
  if (provider === "openrouter") {
    // OpenRouter lists models without a key, so check the key on its own endpoint.
    const res = await fetch(`${OPENROUTER_BASE_URL}/key`, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!res.ok) throw new OpenAI.APIError(res.status, undefined, "OpenRouter key check failed", undefined);
  }
  const client = openAiCompatibleClient(provider, apiKey);
  const ids: string[] = [];
  for await (const m of client.models.list()) ids.push(m.id);
  return ids;
}
