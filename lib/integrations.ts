// Shared config for the Context Manager harness's "Connect tools" feature.
// Slack is a real OAuth 2.0 connection - it needs an app registered on
// Slack's developer console (Client ID/Secret + this app's callback URL
// added as an allowed redirect URI).
// ChatGPT and Claude are model families this dashboard's chat/draft features
// can call, both routed through the single OPENROUTER_API_KEY (see
// lib/openrouter.ts) instead of separate vendor keys, so they show a live
// "connected" status based on whether that key is configured. ChatGPT is the
// priority environment. v1 supports OpenRouter-hosted models only.
// VS Code and MCP are both token-based (see TokenIntegrationConfig below) -
// no external app registration needed. MCP's token is used as a Bearer
// token by a client's own Claude Desktop/Claude.ai/ChatGPT connector/Cursor
// calling /api/mcp - letting their own LLM pull AgentSq data in,
// the reverse of "AgentSq Sandbox" (which pushes a prompt out to their LLM).
import { getEnv } from "./env";

export type IntegrationProvider = "chatgpt" | "claude" | "mcp" | "vscode" | "slack" | "google_sheets" | "own_llm" | "airtable";

interface BaseIntegrationConfig {
  id: IntegrationProvider;
  name: string;
  description: string;
}

export interface OAuthIntegrationConfig extends BaseIntegrationConfig {
  kind: "oauth";
  authorizeUrl: string;
  tokenUrl: string;
  scope?: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  /** How the callback exchanges the code for a token: most use a POST body,
   *  Notion-style providers require HTTP Basic auth instead. */
  tokenAuthStyle: "body" | "basic";
  extraAuthorizeParams?: Record<string, string>;
}

export interface StatusIntegrationConfig extends BaseIntegrationConfig {
  kind: "status";
  /** Env var whose presence means this tool is available; omitted for
   *  providers with no backend concept yet (always shows "Coming soon"). */
  statusEnv?: string;
}

/** A provider the dashboard authenticates FOR the user, instead of the user
 *  pasting a secret - "vscode" generates a personal access token the
 *  client pastes into a VS Code REST client (or any HTTP tool) to call
 *  /api/context-manager with `Authorization: Bearer <token>`, scoped to
 *  this category. No external app registration needed, unlike OAuth. */
export interface TokenIntegrationConfig extends BaseIntegrationConfig {
  kind: "token";
}

/** A provider connected by pasting a secret (not OAuth, not a server-config
 *  status check) - "own_llm" (a client's own OpenRouter key) and "airtable"
 *  (a Personal Access Token, optionally with a second field like a base
 *  id). Always shown and always available to connect - there's no
 *  server-side client id/secret prerequisite like OAuth providers have. */
export interface ApiKeyIntegrationConfig extends BaseIntegrationConfig {
  kind: "apikey";
  placeholder: string;
  /** A second pasted value this provider needs alongside the key (e.g.
   *  Airtable's base id) - omitted for single-field providers like own_llm. */
  extraField?: { label: string; placeholder: string };
}

export type IntegrationConfig = OAuthIntegrationConfig | StatusIntegrationConfig | ApiKeyIntegrationConfig | TokenIntegrationConfig;

export const INTEGRATIONS: Record<IntegrationProvider, IntegrationConfig> = {
  chatgpt: {
    id: "chatgpt",
    kind: "status",
    name: "ChatGPT",
    description: "Priority environment. OpenAI GPT models, available via OpenRouter.",
    statusEnv: "OPENROUTER_API_KEY",
  },
  claude: {
    id: "claude",
    kind: "status",
    name: "Claude",
    description: "Anthropic Claude models, available via OpenRouter.",
    statusEnv: "OPENROUTER_API_KEY",
  },
  mcp: {
    id: "mcp",
    kind: "token",
    name: "Your Claude or ChatGPT (MCP)",
    description: "Generate a token so your own Claude or ChatGPT assistant can query and act on this category's AgentSq data through MCP.",
  },
  vscode: {
    id: "vscode",
    kind: "token",
    name: "VS Code",
    description: "Generate a personal access token to query Context Manager from your own VS Code - no extension required, just a REST client.",
  },
  slack: {
    id: "slack",
    kind: "oauth",
    name: "Slack",
    description: "Post visibility alerts to your own Slack workspace - you'll pick which one during the connect step, not ours.",
    authorizeUrl: "https://slack.com/oauth/v2/authorize",
    tokenUrl: "https://slack.com/api/oauth.v2.access",
    scope: "chat:write",
    clientIdEnv: "SLACK_CLIENT_ID",
    clientSecretEnv: "SLACK_CLIENT_SECRET",
    tokenAuthStyle: "body",
  },
  google_sheets: {
    id: "google_sheets",
    kind: "oauth",
    name: "Google Sheets",
    description: "Export reports straight to a Google Sheet so more people can see the detail.",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scope: "https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file",
    clientIdEnv: "GOOGLE_CLIENT_ID",
    clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    tokenAuthStyle: "body",
    // Needed to get a refresh_token back from Google on the first consent.
    extraAuthorizeParams: { access_type: "offline", prompt: "consent" },
  },
  own_llm: {
    id: "own_llm",
    kind: "apikey",
    name: "Your OpenRouter key",
    description: "Run chat and fix drafts on your own OpenRouter account instead of ours, so the models and usage are yours.",
    placeholder: "sk-or-v1-…",
  },
  airtable: {
    id: "airtable",
    kind: "apikey",
    name: "Airtable",
    description: "Export reports straight into an Airtable base - paste a Personal Access Token and the base id.",
    placeholder: "pat…",
    extraField: { label: "Base ID", placeholder: "app…" },
  },
};

/** The issued tokens a viewer should see as theirs. A client sees only the
 *  tokens they generated, not ones our team made while setting up the
 *  category; admin and team see every token. */
export function tokensVisibleTo<T extends { created_by: string | null }>(
  tokens: T[],
  viewer: { role: string; userId: string }
): Omit<T, "created_by">[] {
  const mine = viewer.role === "client" ? tokens.filter((token) => token.created_by === viewer.userId) : tokens;
  return mine.map(({ created_by: _createdBy, ...token }) => token);
}

export function isIntegrationProvider(value: string): value is IntegrationProvider {
  return value in INTEGRATIONS;
}

export function isOAuthProvider(provider: IntegrationProvider): boolean {
  return INTEGRATIONS[provider].kind === "oauth";
}

export function isProviderConfigured(provider: IntegrationProvider): boolean {
  const cfg = INTEGRATIONS[provider];
  if (cfg.kind === "oauth") {
    return !!(getEnv(cfg.clientIdEnv) && getEnv(cfg.clientSecretEnv));
  }
  if (cfg.kind === "apikey" || cfg.kind === "token") {
    // No server-side prerequisite - always available to connect/generate.
    return true;
  }
  return !!(cfg.statusEnv && getEnv(cfg.statusEnv));
}

/** Base URL used to build the OAuth redirect_uri - set APP_URL in
 *  production (e.g. your Vercel URL); falls back to localhost for dev. */
export function getAppUrl(): string {
  return getEnv("APP_URL") || "http://localhost:3000";
}

export function getRedirectUri(provider: IntegrationProvider): string {
  return `${getAppUrl()}/api/integrations/${provider}/callback`;
}

export function buildAuthorizeUrl(provider: IntegrationProvider, category: string): string {
  const cfg = INTEGRATIONS[provider];
  if (cfg.kind !== "oauth") {
    throw new Error(`${cfg.name} does not support OAuth connect.`);
  }
  const clientId = getEnv(cfg.clientIdEnv) ?? "";
  const url = new URL(cfg.authorizeUrl);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", getRedirectUri(provider));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", Buffer.from(category).toString("base64url"));
  if (cfg.scope) url.searchParams.set("scope", cfg.scope);
  for (const [k, v] of Object.entries(cfg.extraAuthorizeParams ?? {})) {
    url.searchParams.set(k, v);
  }
  return url.toString();
}

export interface TokenResult {
  access_token: string;
  refresh_token?: string;
  account_label?: string;
}

export async function exchangeCodeForToken(
  provider: IntegrationProvider,
  code: string
): Promise<TokenResult> {
  const cfg = INTEGRATIONS[provider];
  if (cfg.kind !== "oauth") {
    throw new Error(`${cfg.name} does not support OAuth connect.`);
  }
  const clientId = getEnv(cfg.clientIdEnv) ?? "";
  const clientSecret = getEnv(cfg.clientSecretEnv) ?? "";
  const redirectUri = getRedirectUri(provider);

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  });

  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" };
  if (cfg.tokenAuthStyle === "basic") {
    headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
  } else {
    body.set("client_id", clientId);
    body.set("client_secret", clientSecret);
  }

  const res = await fetch(cfg.tokenUrl, { method: "POST", headers, body });
  const json = (await res.json()) as Record<string, unknown>;

  if (!res.ok || json.error) {
    throw new Error(`${cfg.name} token exchange failed: ${json.error_description ?? json.error ?? res.status}`);
  }

  return {
    access_token: (json.access_token as string) ?? "",
    refresh_token: json.refresh_token as string | undefined,
    account_label:
      (json.team as { name?: string } | undefined)?.name ??
      (json.workspace_name as string | undefined) ??
      undefined,
  };
}

