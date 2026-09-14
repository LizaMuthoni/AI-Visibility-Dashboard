// Shared OAuth 2.0 config for the Context Manager harness's "Connect tools"
// feature. Each provider needs a real app registered on that platform's
// developer console (Client ID/Secret + this app's callback URL added as an
// allowed redirect URI) - see docs/CONNECT-TOOLS-SETUP.md for exact steps.
export type IntegrationProvider = "slack" | "google-drive" | "notion" | "dropbox" | "linear";

export interface IntegrationConfig {
  id: IntegrationProvider;
  name: string;
  description: string;
  authorizeUrl: string;
  tokenUrl: string;
  scope?: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  /** How the callback exchanges the code for a token: most use a POST body,
   *  Notion requires HTTP Basic auth with client_id:client_secret instead. */
  tokenAuthStyle: "body" | "basic";
  extraAuthorizeParams?: Record<string, string>;
}

export const INTEGRATIONS: Record<IntegrationProvider, IntegrationConfig> = {
  slack: {
    id: "slack",
    name: "Slack",
    description: "Post visibility alerts and share Context Manager answers to a channel.",
    authorizeUrl: "https://slack.com/oauth/v2/authorize",
    tokenUrl: "https://slack.com/api/oauth.v2.access",
    scope: "channels:read,chat:write",
    clientIdEnv: "SLACK_CLIENT_ID",
    clientSecretEnv: "SLACK_CLIENT_SECRET",
    tokenAuthStyle: "body",
  },
  "google-drive": {
    id: "google-drive",
    name: "Google Drive",
    description: "Pull briefs and docs in as grounding context for the chatbox.",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scope: "https://www.googleapis.com/auth/drive.readonly",
    clientIdEnv: "GOOGLE_CLIENT_ID",
    clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    tokenAuthStyle: "body",
    extraAuthorizeParams: { access_type: "offline", prompt: "consent" },
  },
  notion: {
    id: "notion",
    name: "Notion",
    description: "Reference product/marketing docs stored in Notion.",
    authorizeUrl: "https://api.notion.com/v1/oauth/authorize",
    tokenUrl: "https://api.notion.com/v1/oauth/token",
    clientIdEnv: "NOTION_CLIENT_ID",
    clientSecretEnv: "NOTION_CLIENT_SECRET",
    tokenAuthStyle: "basic",
    extraAuthorizeParams: { owner: "user" },
  },
  dropbox: {
    id: "dropbox",
    name: "Dropbox",
    description: "Bring in shared assets and reports for a category.",
    authorizeUrl: "https://www.dropbox.com/oauth2/authorize",
    tokenUrl: "https://api.dropboxapi.com/oauth2/token",
    clientIdEnv: "DROPBOX_CLIENT_ID",
    clientSecretEnv: "DROPBOX_CLIENT_SECRET",
    tokenAuthStyle: "body",
    extraAuthorizeParams: { token_access_type: "offline" },
  },
  linear: {
    id: "linear",
    name: "Linear",
    description: "Turn a fix-list item into a tracked issue automatically.",
    authorizeUrl: "https://linear.app/oauth/authorize",
    tokenUrl: "https://api.linear.app/oauth/token",
    scope: "read",
    clientIdEnv: "LINEAR_CLIENT_ID",
    clientSecretEnv: "LINEAR_CLIENT_SECRET",
    tokenAuthStyle: "body",
  },
};

export function isIntegrationProvider(value: string): value is IntegrationProvider {
  return value in INTEGRATIONS;
}

export function isProviderConfigured(provider: IntegrationProvider): boolean {
  const cfg = INTEGRATIONS[provider];
  return !!(process.env[cfg.clientIdEnv] && process.env[cfg.clientSecretEnv]);
}

/** Base URL used to build the OAuth redirect_uri - set APP_URL in
 *  production (e.g. your Vercel URL); falls back to localhost for dev. */
export function getAppUrl(): string {
  return process.env.APP_URL || "http://localhost:3000";
}

export function getRedirectUri(provider: IntegrationProvider): string {
  return `${getAppUrl()}/api/integrations/${provider}/callback`;
}

export function buildAuthorizeUrl(provider: IntegrationProvider, category: string): string {
  const cfg = INTEGRATIONS[provider];
  const clientId = process.env[cfg.clientIdEnv] ?? "";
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
  const clientId = process.env[cfg.clientIdEnv] ?? "";
  const clientSecret = process.env[cfg.clientSecretEnv] ?? "";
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
