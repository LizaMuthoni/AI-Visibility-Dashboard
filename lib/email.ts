// Shared outbound email - used by "Request more agents" (Agents page) and
// "Request help" (Fix list). Sends via Resend's HTTP API (works on
// Cloudflare Workers - no raw SMTP sockets needed), configured with a
// RESEND_API_KEY secret. Gracefully no-ops with an error result (never
// throws) so a missing/misconfigured key doesn't break the page - callers
// show the error inline instead.
import { getEnv } from "./env";
import { reportSender } from "./reportBrand";

const RESEND_API_URL = "https://api.resend.com/emails";

export interface SendEmailInput {
  to: string[];
  subject: string;
  html: string;
  replyTo?: string;
}

export async function sendEmail(input: SendEmailInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const apiKey = getEnv("RESEND_API_KEY");
  if (!apiKey) {
    return { ok: false, error: "Email isn't configured on the server yet (RESEND_API_KEY missing)." };
  }
  const from = reportSender(getEnv("RESEND_FROM"));

  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: input.to,
        subject: input.subject,
        html: input.html,
        reply_to: input.replyTo,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, error: `Email API returned ${res.status}: ${text}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** The team inboxes that should hear about client-initiated requests (more
 *  agents, "rescue me" help, access requests, sample report requests) and the
 *  monitoring alerts - kept in one place so every feature stays in sync if the
 *  roster changes. The first one is the reply-to on emails to clients. */
export const TEAM_ESCALATION_EMAILS = ["josh@frameworks.social", "elizabeth@frameworks.social", "robley@frameworks.social", "steve@frameworks.social"];
