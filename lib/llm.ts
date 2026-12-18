// Text generation for chat and fix drafts, on whichever LLM a category uses:
// the client's own (Connect Tools > "Your own LLM": OpenAI, Anthropic or
// Gemini) or, by default, the platform's Claude.
// Every caller needs plain text in and text out, so this exposes just that.
//
// OpenAI and Gemini share the OpenAI-style chat completions API (Gemini
// through its OpenAI-compatible endpoint). Anthropic goes through the
// official Anthropic SDK.
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { getEnv } from "./env";
import { OWN_LLM_PROVIDERS, isOwnLlmProvider, type OwnLlmProvider } from "./ownLlmProviders";

export interface TextRequest {
  system?: string;
  messages: { role: "user" | "assistant"; content: string }[];
  maxTokens: number;
}

export interface TextLlm {
  complete(req: TextRequest): Promise<string>;
  stream(req: TextRequest): AsyncIterable<string>;
}

/** What is saved with a connected own-LLM key (integrations.config_json). */
export interface OwnLlmConfig {
  provider: OwnLlmProvider;
  model: string | null;
}

/** Null for a key that can no longer be used: OpenRouter keys (OpenRouter is
 *  retired), including rows saved before providers existed, which have no
 *  config and were always OpenRouter. Those categories use the platform's
 *  Claude until the client connects another provider. */
export function parseOwnLlmConfig(config: Record<string, unknown> | null | undefined): OwnLlmConfig | null {
  if (!isOwnLlmProvider(config?.provider)) return null;
  const model = typeof config.model === "string" && config.model.trim() ? config.model.trim() : null;
  return { provider: config.provider, model };
}

const OPENAI_COMPATIBLE_BASE_URL: Record<Exclude<OwnLlmProvider, "anthropic">, string> = {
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
  // use the platform's native fetch.
  return new OpenAI({ apiKey, baseURL: OPENAI_COMPATIBLE_BASE_URL[provider], fetch: globalThis.fetch });
}

function openAiCompatibleLlm(client: OpenAI, model: string): TextLlm {
  const messages = (req: TextRequest) => [
    ...(req.system ? [{ role: "system" as const, content: req.system }] : []),
    ...req.messages,
  ];
  return {
    async complete(req) {
      const response = await client.chat.completions.create({ model, messages: messages(req), max_tokens: req.maxTokens });
      return response.choices[0]?.message?.content ?? "";
    },
    async *stream(req) {
      const stream = await client.chat.completions.create({ model, messages: messages(req), max_tokens: req.maxTokens, stream: true });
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
  if (!model) throw new Error(`No model saved for this ${OWN_LLM_PROVIDERS[config.provider].label} key. Reconnect it and name a model.`);
  return openAiCompatibleLlm(openAiCompatibleClient(config.provider, apiKey), model);
}

/** The platform's Claude model; PLATFORM_CLAUDE_MODEL overrides it. */
export const DEFAULT_PLATFORM_CLAUDE_MODEL = "claude-opus-5-5";

/** Why the platform's Claude can't run, or null when its key is set. */
export function platformLlmMissingKey(): string | null {
  return getEnv("ANTHROPIC_API_KEY") ? null : "ANTHROPIC_API_KEY is not configured on the server.";
}

/** The platform's shared Claude key. */
export function platformLlm(): TextLlm {
  const client = new Anthropic({ apiKey: getEnv("ANTHROPIC_API_KEY") ?? "", baseURL: ANTHROPIC_BASE_URL, fetch: globalThis.fetch });
  return claudeLlm(client, getEnv("PLATFORM_CLAUDE_MODEL")?.trim() || DEFAULT_PLATFORM_CLAUDE_MODEL);
}

/** The category's own LLM if it connected one, else the platform's. */
export async function getTextLlmForCategory(category: string): Promise<TextLlm> {
  if (getEnv("SUPABASE_URL") && getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    try {
      const { getIntegrationAccessToken, listConnectedProviders } = await import("./supabase");
      const ownKey = await getIntegrationAccessToken(category, "own_llm");
      if (ownKey) {
        const connected = await listConnectedProviders(category);
        const config = parseOwnLlmConfig(connected.own_llm?.config);
        if (config) return ownLlm(ownKey, config);
      }
    } catch {
      // Fall through to the platform's shared key.
    }
  }
  return platformLlm();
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
  return { ok: true, model: bare(model) };
}

async function listModels(provider: OwnLlmProvider, apiKey: string): Promise<string[]> {
  if (provider === "anthropic") {
    const client = new Anthropic({ apiKey, baseURL: ANTHROPIC_BASE_URL, fetch: globalThis.fetch });
    const ids: string[] = [];
    for await (const m of client.models.list()) ids.push(m.id);
    return ids;
  }
  const client = openAiCompatibleClient(provider, apiKey);
  const ids: string[] = [];
  for await (const m of client.models.list()) ids.push(m.id);
  return ids;
}
