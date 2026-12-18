// Connection checks (ADM-08): tests every client's connected tools and
// AgentSq's own GitHub token, records the result in connection_checks, and
// emails the team about any that just stopped working. Run daily by the
// visibility-alerts workflow, or from Monitoring's "Check now".
import { supabase, listConnectedProviders, listIssuedTokens, getIntegrationAccessToken } from "./supabase";
import { listCategories } from "./metrics";
import { getEnv } from "./env";
import { checkConnectionCredential } from "./actionExecutors";
import { parseOwnLlmConfig, verifyOwnLlmKey } from "./llm";
import {
  CLIENT_CONNECTIONS,
  PLATFORM_CATEGORY,
  brokenConnectionsEmail,
  fromCredentialCheck,
  fromIssuedTokens,
  newlyBroken,
  type ConnectionCheck,
  type ConnectionState,
} from "./connectionStatus";

type Result = { state: ConnectionState; message: string };

async function checkOwnLlm(category: string, config: Record<string, unknown>): Promise<Result> {
  const key = await getIntegrationAccessToken(category, "own_llm");
  if (!key) return { state: "not_set_up", message: "No key saved." };
  const parsed = parseOwnLlmConfig(config);
  if (!parsed) return { state: "expired", message: "This is an OpenRouter key, which no longer works. Connect an OpenAI, Anthropic or Gemini key instead." };
  const { provider, model } = parsed;
  const result = await verifyOwnLlmKey(provider, key, model);
  if (result.ok) return { state: "connected", message: `${provider} key works${model ? ` with ${model}` : ""}.` };
  return { state: /didn't accept/.test(result.error) ? "expired" : "failing", message: result.error };
}

/** Every check for one client; a tool they haven't connected is "not set up" without a network call. */
async function checkClient(category: string, now: string): Promise<ConnectionCheck[]> {
  const [connected, tokens] = await Promise.all([listConnectedProviders(category), listIssuedTokens(category).catch(() => [])]);
  return Promise.all(
    CLIENT_CONNECTIONS.map(async ({ id }): Promise<ConnectionCheck> => {
      let result: Result;
      try {
        if (id === "mcp" || id === "vscode") result = fromIssuedTokens(tokens, id);
        else if (!connected[id]) result = { state: "not_set_up", message: "Not connected." };
        else if (id === "own_llm") result = await checkOwnLlm(category, connected[id].config);
        else result = fromCredentialCheck(await checkConnectionCredential(category, id));
      } catch (err) {
        result = { state: "failing", message: `The check itself failed: ${err instanceof Error ? err.message : String(err)}` };
      }
      return { category, provider: id, ...result, checked_at: now };
    })
  );
}

async function checkPlatform(now: string): Promise<ConnectionCheck[]> {
  const result = getEnv("GH_DISPATCH_TOKEN")
    ? fromCredentialCheck(await checkConnectionCredential(PLATFORM_CATEGORY, "github"))
    : { state: "not_set_up" as const, message: "GH_DISPATCH_TOKEN is not configured." };
  return [{ category: PLATFORM_CATEGORY, provider: "github", ...result, checked_at: now }];
}

export async function listConnectionChecks(): Promise<ConnectionCheck[]> {
  const { data, error } = await supabase.from("connection_checks").select("category, provider, state, message, checked_at");
  if (error) {
    throw new Error(/connection_checks/.test(error.message) ? "Connection checks need the latest database migration to be applied." : error.message);
  }
  return (data ?? []) as ConnectionCheck[];
}

/** Runs every check, saves the results and alerts the team about new breakages. */
export async function runConnectionChecks(opts: { onlyCategory?: string } = {}): Promise<{ checks: ConnectionCheck[]; broken: ConnectionCheck[]; alerted: boolean }> {
  const now = new Date().toISOString();
  const categories = opts.onlyCategory ? [opts.onlyCategory] : (await listCategories()).map((c) => c.slug);
  const checks = [
    ...(opts.onlyCategory ? [] : await checkPlatform(now)),
    ...(await Promise.all(categories.map((c) => checkClient(c, now)))).flat(),
  ];

  const previous = await listConnectionChecks();
  const { error } = await supabase.from("connection_checks").upsert(checks, { onConflict: "category,provider" });
  if (error) throw new Error(`Failed to save connection checks: ${error.message}`);

  const broken = newlyBroken(previous, checks);
  let alerted = false;
  if (broken.length > 0) {
    const appUrl = (getEnv("APP_URL") || "https://app.agentsq.co").replace(/\/+$/, "");
    const email = brokenConnectionsEmail(broken, `${appUrl}/admin/monitoring?tab=connections`);
    // Through the action executor, so the alert is in the audit trail; it
    // needs a real category, so a platform-only breakage goes straight out.
    const clientCategory = broken.find((c) => c.category !== PLATFORM_CATEGORY)?.category;
    try {
      if (clientCategory) {
        const { requestAction } = await import("./actionService");
        const { request } = await requestAction({
          category: clientCategory,
          actionType: "help_email",
          payload: { subject: email.subject, html: email.html },
          actor: { id: null, role: "system", category: clientCategory, label: "connection check" },
        });
        alerted = request.state === "succeeded";
      } else {
        const { sendEmail, TEAM_ESCALATION_EMAILS } = await import("./email");
        alerted = (await sendEmail({ to: TEAM_ESCALATION_EMAILS, subject: email.subject, html: email.html })).ok;
      }
    } catch {
      // The results are saved and show on Monitoring either way.
    }
  }
  return { checks, broken, alerted };
}
