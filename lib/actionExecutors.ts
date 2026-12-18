import { rollbackTable } from "./reportBrand";
import { getEnv } from "./env";
import { sendEmail, TEAM_ESCALATION_EMAILS } from "./email";
import { agentsqGithubRepo, createGithubIssue, dispatchRefreshWorkflow } from "./githubDispatch";
import { getIntegrationAccessToken, getIntegrationConfig, getIntegrationTokens } from "./supabase";
import { assertExecutorContract } from "./actionCore";

export type RollbackCapability = "automatic" | "manual" | "none";
export type ActionCredentialStatus = "pass" | "warn" | "fail";

export interface ActionExecutionContext {
  id: string;
  category: string;
  actionType: string;
  targetSystem: string;
  fixTitle: string | null;
  payload: Record<string, unknown>;
}

export interface ActionExecutionResult {
  result: Record<string, unknown>;
  externalReference: Record<string, unknown>;
  rollbackSnapshot: Record<string, unknown>;
}

export class ActionExecutionError extends Error {
  constructor(
    message: string,
    readonly externalReference: Record<string, unknown>,
    readonly rollbackSnapshot: Record<string, unknown>
  ) {
    super(message);
    this.name = "ActionExecutionError";
  }
}

export interface ActionExecutor {
  targetSystem: string;
  clientControlled: boolean;
  rollbackCapability: RollbackCapability;
  /** Repeatable actions (report exports) may legitimately run again after an
   *  earlier identical request succeeded; only in-flight duplicates block. */
  repeatable?: boolean;
  maxPayloadBytes: number;
  validatePayload(context: ActionExecutionContext): { status: "pass" | "fail"; message: string };
  checkCredential(context: ActionExecutionContext): Promise<{ status: ActionCredentialStatus; message: string }>;
  capturePreChange(context: ActionExecutionContext): Promise<Record<string, unknown>>;
  execute(context: ActionExecutionContext): Promise<ActionExecutionResult>;
  rollback(context: ActionExecutionContext, snapshot: Record<string, unknown>, reference: Record<string, unknown>): Promise<{ result: Record<string, unknown>; instructions?: string }>;
}

const passNoCredential = async () => ({ status: "pass" as const, message: "No external credential is needed for this internal action." });
const checkEmailCredential = async () => getEnv("RESEND_API_KEY")
  ? { status: "pass" as const, message: "Resend credential is configured for the internal team notification." }
  : { status: "fail" as const, message: "RESEND_API_KEY is not configured." };
const emptySnapshot = async () => ({ operation: "create" });
const emptyPayload = (context: ActionExecutionContext) => Object.keys(context.payload).length === 0
  ? { status: "pass" as const, message: "No action-specific payload is required." }
  : { status: "fail" as const, message: "This action accepts an empty payload only." };

async function checkGithubCredential(): Promise<{ status: ActionCredentialStatus; message: string }> {
  const token = getEnv("GH_DISPATCH_TOKEN");
  if (!token) return { status: "fail", message: "GH_DISPATCH_TOKEN is not configured." };
  const repo = agentsqGithubRepo();
  if (!repo) return { status: "fail", message: "GH_REPO is not configured." };
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "agentsq-dashboard" },
    });
    if (!response.ok) return { status: "fail", message: `AgentSq GitHub credential/repository check returned ${response.status}.` };
    return { status: "pass", message: "AgentSq GitHub repository is reachable with the configured credential." };
  } catch {
    return { status: "warn", message: "Could not verify the AgentSq GitHub credential before execution." };
  }
}

async function checkAirtableCredential(context: ActionExecutionContext): Promise<{ status: ActionCredentialStatus; message: string }> {
  const token = await getIntegrationAccessToken(context.category, "airtable");
  if (!token) return { status: "fail", message: "Airtable is not connected for this category." };
  try {
    const response = await fetch("https://api.airtable.com/v0/meta/whoami", { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 401) return { status: "fail", message: "Airtable rejected the credential." };
    if (response.status === 403) return { status: "warn", message: "Airtable did not allow the side-effect-free identity probe; base/write scope will be checked by the export request." };
    if (!response.ok) return { status: "fail", message: `Airtable credential check returned ${response.status}.` };
    return { status: "warn", message: "Airtable token is valid; base/table write scope cannot be proven without creating a record." };
  } catch {
    return { status: "warn", message: "Could not verify Airtable reachability; the credential is present." };
  }
}

async function checkGoogleCredential(context: ActionExecutionContext): Promise<{ status: ActionCredentialStatus; message: string }> {
  const tokens = await getIntegrationTokens(context.category, "google_sheets");
  if (!tokens) return { status: "fail", message: "Google Sheets is not connected for this category." };
  try {
    const body = new URLSearchParams({ access_token: tokens.access_token });
    const response = await fetch("https://oauth2.googleapis.com/tokeninfo", { method: "POST", body });
    if (!response.ok) {
      return tokens.refresh_token
        ? { status: "warn", message: "Access token needs refresh; a refresh token is available for execution." }
        : { status: "fail", message: `Google credential check returned ${response.status}.` };
    }
    const info = await response.json() as { scope?: string };
    const scopes = new Set((info.scope ?? "").split(/\s+/));
    const validScopes = scopes.has("https://www.googleapis.com/auth/spreadsheets") && scopes.has("https://www.googleapis.com/auth/drive.file");
    return validScopes
      ? { status: "pass", message: "Google credential is valid with Sheets creation and Drive file scope." }
      : { status: "fail", message: "Google credential is missing a required Sheets or Drive file scope." };
  } catch {
    return { status: "warn", message: "Could not verify Google token details before execution." };
  }
}

async function checkSlackCredential(context: ActionExecutionContext): Promise<{ status: ActionCredentialStatus; message: string }> {
  const token = await getIntegrationAccessToken(context.category, "slack");
  const config = await getIntegrationConfig(context.category, "slack");
  if (!token) return { status: "fail", message: "Slack is not connected for this category." };
  if (typeof config.channel_id !== "string" || !config.channel_id.trim()) {
    return { status: "fail", message: "Choose a Slack channel before sending alerts." };
  }
  try {
    const response = await fetch("https://slack.com/api/auth.test", { headers: { Authorization: `Bearer ${token}` } });
    const result = await response.json() as { ok?: boolean; error?: string };
    if (!response.ok || !result.ok) return { status: "fail", message: `Slack credential check failed${result.error ? `: ${result.error}` : "."}` };
    return { status: "warn", message: `Slack credential is valid; channel ${config.channel_id} cannot be checked without channels:read and will be validated by the post request.` };
  } catch {
    return { status: "warn", message: "Could not verify Slack credential; token and channel are configured." };
  }
}

/** ADM-08: the same credential checks, run daily per client by
 *  lib/connectionChecks.ts. None of them changes anything on the other side. */
export async function checkConnectionCredential(
  category: string,
  provider: "slack" | "google_sheets" | "airtable" | "github"
): Promise<{ status: ActionCredentialStatus; message: string }> {
  const context: ActionExecutionContext = { id: "connection-check", category, actionType: "connection_check", targetSystem: provider, fixTitle: null, payload: {} };
  if (provider === "slack") return checkSlackCredential(context);
  if (provider === "google_sheets") return checkGoogleCredential(context);
  if (provider === "airtable") return checkAirtableCredential(context);
  return checkGithubCredential();
}

const EXECUTORS: Record<string, ActionExecutor> = {
  github_issue: {
    targetSystem: "agentsq_github",
    clientControlled: false,
    rollbackCapability: "automatic",
    maxPayloadBytes: 100_000,
    validatePayload(context) {
      const title = context.payload.title;
      const body = context.payload.body;
      // The target repository is fixed by GH_REPO; a payload may not name one.
      const unknownKeys = Object.keys(context.payload).filter((key) => !["title", "body", "labels"].includes(key));
      if (unknownKeys.length > 0) {
        return { status: "fail", message: `GitHub issue payload has unsupported field(s): ${unknownKeys.join(", ")}. Issues are always created in the AgentSq repository.` };
      }
      const labels = context.payload.labels;
      const validLabels = labels === undefined || (Array.isArray(labels) && labels.length <= 10 && labels.every((label) => typeof label === "string" && label.length <= 50));
      const valid = typeof title === "string" && title.trim().length > 0 && title.length <= 256 && typeof body === "string" && validLabels;
      return { status: valid ? "pass" : "fail", message: valid ? "GitHub issue title and body are valid." : "GitHub issue requires a title of 1-256 characters, a string body, and at most 10 short string labels." };
    },
    checkCredential: checkGithubCredential,
    capturePreChange: emptySnapshot,
    async execute(context) {
      const title = String(context.payload.title ?? "").trim();
      const body = String(context.payload.body ?? "");
      const labels = Array.isArray(context.payload.labels) ? context.payload.labels.map(String) : [];
      if (!title) throw new Error("GitHub issue title is required.");
      const result = await createGithubIssue(title, body, labels);
      if (!result.ok) throw new Error(result.error);
      return { result: { ok: true }, externalReference: { url: result.url }, rollbackSnapshot: { operation: "create" } };
    },
    async rollback(_context, _snapshot, reference) {
      const url = String(reference.url ?? "");
      const issueNumber = url.match(/\/issues\/(\d+)/)?.[1];
      const token = getEnv("GH_DISPATCH_TOKEN");
      const repo = agentsqGithubRepo();
      if (!issueNumber || !token || !repo) throw new Error("GitHub issue reference, credential, or GH_REPO is unavailable.");
      // Only close issues the action created in the configured repository.
      if (!url.startsWith(`https://github.com/${repo}/issues/`)) throw new Error("The recorded issue is not in the configured AgentSq repository.");
      const response = await fetch(`https://api.github.com/repos/${repo}/issues/${issueNumber}`, {
        method: "PATCH",
        headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "agentsq-dashboard", "Content-Type": "application/json" },
        body: JSON.stringify({ state: "closed" }),
      });
      if (!response.ok) throw new Error(`GitHub issue close returned ${response.status}.`);
      return { result: { closed: true } };
    },
  },
  google_sheets_export: {
    targetSystem: "google_sheets",
    clientControlled: true,
    rollbackCapability: "automatic",
    repeatable: true,
    maxPayloadBytes: 10_000,
    validatePayload: emptyPayload,
    checkCredential: checkGoogleCredential,
    capturePreChange: emptySnapshot,
    async execute(context) {
      const { exportReportToGoogleSheets } = await import("./reportExport");
      const result = await exportReportToGoogleSheets(context.category);
      if (!result.ok) {
        if (result.spreadsheetId) throw new ActionExecutionError(result.error || "Google Sheets export partially failed.", { url: result.url, spreadsheet_id: result.spreadsheetId }, { operation: "create" });
        throw new Error(result.error || "Google Sheets export failed.");
      }
      return { result: { ok: true }, externalReference: { url: result.url, spreadsheet_id: result.spreadsheetId }, rollbackSnapshot: { operation: "create" } };
    },
    async rollback(context, _snapshot, reference) {
      const tokens = await getIntegrationTokens(context.category, "google_sheets");
      const spreadsheetId = String(reference.spreadsheet_id ?? "");
      if (!tokens || !spreadsheetId) throw new Error("Google spreadsheet reference or credential is unavailable.");
      const deleteFile = (accessToken: string) => fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(spreadsheetId)}`, {
        method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` },
      });
      let accessToken = tokens.access_token;
      let response = await deleteFile(accessToken);
      if (response.status === 401 && tokens.refresh_token) {
        const { refreshGoogleToken } = await import("./reportExport");
        accessToken = await refreshGoogleToken(tokens.refresh_token);
        const { saveIntegration } = await import("./supabase");
        await saveIntegration(context.category, "google_sheets", accessToken, tokens.refresh_token);
        response = await deleteFile(accessToken);
      }
      if (!response.ok && response.status !== 404) throw new Error(`Google Drive delete returned ${response.status}.`);
      return { result: { deleted: true } };
    },
  },
  airtable_export: {
    targetSystem: "airtable",
    clientControlled: true,
    rollbackCapability: "automatic",
    repeatable: true,
    maxPayloadBytes: 10_000,
    validatePayload: emptyPayload,
    checkCredential: checkAirtableCredential,
    capturePreChange: emptySnapshot,
    async execute(context) {
      const { exportReportToAirtable } = await import("./reportExport");
      const result = await exportReportToAirtable(context.category);
      if (!result.ok) {
        if (result.recordIds?.length) {
          throw new ActionExecutionError(result.error || "Airtable export partially failed.", {
            url: result.url ?? null,
            base_id: result.url ? new URL(result.url).pathname.split("/").filter(Boolean).at(-1) : null,
            table_name: result.tableName,
            record_ids: result.recordIds,
          }, { operation: "create" });
        }
        throw new Error(result.error || "Airtable export failed.");
      }
      return { result: { ok: true, records_created: result.recordIds.length }, externalReference: { url: result.url, base_id: new URL(result.url).pathname.split("/").filter(Boolean).at(-1), table_name: result.tableName, record_ids: result.recordIds }, rollbackSnapshot: { operation: "create" } };
    },
    async rollback(context, _snapshot, reference) {
      const token = await getIntegrationAccessToken(context.category, "airtable");
      const baseId = String(reference.base_id ?? "");
      const recordIds = Array.isArray(reference.record_ids) ? reference.record_ids.map(String) : [];
      if (!token || !baseId || recordIds.length === 0) throw new Error("Airtable records or credential are unavailable.");
      for (const id of recordIds) {
        const response = await fetch(`https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(rollbackTable(reference.table_name))}/${encodeURIComponent(id)}`, {
          method: "DELETE", headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok && response.status !== 404) throw new Error(`Airtable delete returned ${response.status} for a created record.`);
      }
      return { result: { deleted_record_count: recordIds.length } };
    },
  },
  slack_message: {
    targetSystem: "slack",
    clientControlled: true,
    rollbackCapability: "manual",
    maxPayloadBytes: 40_000,
    validatePayload(context) {
      const text = context.payload.text;
      const valid = typeof text === "string" && text.trim().length > 0 && text.length <= 40_000;
      return { status: valid ? "pass" : "fail", message: valid ? "Slack message text is valid." : "Slack message requires 1-40000 characters of text." };
    },
    checkCredential: checkSlackCredential,
    capturePreChange: async () => ({ instruction: "Slack messages are not deleted automatically; an authorized workspace user must delete the posted message." }),
    async execute(context) {
      const token = await getIntegrationAccessToken(context.category, "slack");
      const config = await getIntegrationConfig(context.category, "slack");
      const response = await fetch("https://slack.com/api/chat.postMessage", {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ channel: config.channel_id, text: String(context.payload.text ?? "") }),
      });
      const result = await response.json() as { ok?: boolean; error?: string; channel?: string; ts?: string };
      if (!response.ok || !result.ok) throw new Error(`Slack message failed${result.error ? `: ${result.error}` : "."}`);
      return { result: { ok: true }, externalReference: { channel: result.channel, timestamp: result.ts }, rollbackSnapshot: { channel: result.channel, timestamp: result.ts } };
    },
    async rollback(_context, snapshot) {
      return { result: { manual: true }, instructions: `Delete the posted Slack message in channel ${String(snapshot.channel ?? "unknown")} at ${String(snapshot.timestamp ?? "unknown")}.` };
    },
  },
  help_email: {
    targetSystem: "agentsq_team_email",
    clientControlled: false,
    rollbackCapability: "none",
    // Asking for help again on the same fix must always reach the team; the
    // activation ticket itself is deduplicated in createActivationRequest.
    repeatable: true,
    maxPayloadBytes: 20_000,
    validatePayload(context) {
      const valid = typeof context.payload.subject === "string" && typeof context.payload.html === "string";
      return { status: valid ? "pass" : "fail", message: valid ? "Email subject and body are valid." : "Email action requires subject and HTML body strings." };
    },
    checkCredential: checkEmailCredential,
    capturePreChange: emptySnapshot,
    async execute(context) {
      const payload = context.payload;
      const result = await sendEmail({
        to: TEAM_ESCALATION_EMAILS,
        subject: String(payload.subject ?? "AgentSq client requested help"),
        html: String(payload.html ?? ""),
      });
      if (!result.ok) throw new Error(result.error || "Help email failed.");
      let activationRequestId: number | null = null;
      if (context.fixTitle) {
        const { createActivationRequest } = await import("./supabase");
        activationRequestId = await createActivationRequest({
          category: context.category,
          fixTitle: context.fixTitle,
          requesterEmail: typeof payload.requester_email === "string" ? payload.requester_email : undefined,
          urgency: payload.urgency === "high" || payload.urgency === "low" ? payload.urgency : "medium",
          message: typeof payload.message === "string" ? payload.message : undefined,
          evidence: typeof payload.evidence === "string" ? payload.evidence : undefined,
          priorAttempts: typeof payload.prior_attempts === "string" ? payload.prior_attempts : undefined,
        });
      }
      return { result: { email_sent: true, activation_request_id: activationRequestId }, externalReference: { activation_request_id: activationRequestId }, rollbackSnapshot: { operation: "notify" } };
    },
    async rollback() { return { result: { reversible: false } }; },
  },
  // IMP-08: tells the client a fix needs them (approval, draft back, retest
  // result), straight away or as a daily digest. Sent as an action so every
  // message is in the audit trail; one message per event is enforced by
  // fix_notifications, and an identical payload is blocked as a duplicate.
  client_notification: {
    targetSystem: "client_email",
    clientControlled: false,
    rollbackCapability: "none",
    maxPayloadBytes: 60_000,
    validatePayload(context) {
      const to = context.payload.to;
      const validTo = Array.isArray(to) && to.length > 0 && to.length <= 10 && to.every((t) => typeof t === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t));
      const valid = validTo && typeof context.payload.subject === "string" && typeof context.payload.html === "string";
      return { status: valid ? "pass" : "fail", message: valid ? "Recipients, subject and body are valid." : "A client notification needs 1-10 recipient addresses, a subject and an HTML body." };
    },
    checkCredential: checkEmailCredential,
    capturePreChange: emptySnapshot,
    async execute(context) {
      const to = (context.payload.to as string[]).map(String);
      const result = await sendEmail({ to, subject: String(context.payload.subject), html: String(context.payload.html), replyTo: TEAM_ESCALATION_EMAILS[0] });
      if (!result.ok) throw new Error(result.error || "Notification email failed.");
      return { result: { email_sent: true, recipients: to.length }, externalReference: { recipients: to.length }, rollbackSnapshot: { operation: "notify" } };
    },
    async rollback() { return { result: { reversible: false } }; },
  },
  refresh_dispatch: {
    targetSystem: "agentsq_pipeline",
    clientControlled: false,
    rollbackCapability: "none",
    // Every click is a new refresh; startRefresh (lib/refreshAlerts.ts) makes
    // one while another is running wait for it instead.
    repeatable: true,
    maxPayloadBytes: 10_000,
    validatePayload: emptyPayload,
    checkCredential: async () => getEnv("GH_DISPATCH_TOKEN")
      ? { status: "pass", message: "AgentSq workflow credential is configured." }
      : { status: "fail", message: "GH_DISPATCH_TOKEN is not configured." },
    capturePreChange: emptySnapshot,
    async execute(context) {
      const result = await dispatchRefreshWorkflow(context.category);
      if (!result.ok) throw new Error(result.error);
      return { result: { queued: true }, externalReference: { category: context.category }, rollbackSnapshot: { operation: "dispatch" } };
    },
    async rollback() { return { result: { reversible: false } }; },
  },
};

export function getActionExecutor(actionType: string): ActionExecutor {
  const executor = EXECUTORS[actionType];
  if (!executor) throw new Error(`No executor registered for action type "${actionType}".`);
  assertExecutorContract(executor);
  return executor;
}

export function listActionTypes() {
  return Object.entries(EXECUTORS).map(([actionType, executor]) => ({
    actionType,
    targetSystem: executor.targetSystem,
    clientControlled: executor.clientControlled,
    rollbackCapability: executor.rollbackCapability,
  }));
}
