// Sends a client login's set-password link: the invite from an access
// request (J-07), a resend, or a reset from the Clients page (ADM-03). If the
// email can't go out, the link comes back so an admin can pass it on.
import { clientIdToEmail, createSetPasswordToken } from "./provisioning";
import { inviteEmail, setPasswordUrl, usernameFor } from "../accessRequests";

export type SendLinkResult = { emailed: true } | { emailed: false; error: string; link: string };

export async function sendSetPasswordLink(input: {
  appUrl: string;
  category: string;
  to: string;
  fullName: string;
  reset?: boolean;
}): Promise<SendLinkResult> {
  const appUrl = input.appUrl.replace(/\/+$/, "");
  const token = await createSetPasswordToken(clientIdToEmail(input.category));
  const link = setPasswordUrl(appUrl, token);
  const email = inviteEmail({ fullName: input.fullName, username: usernameFor(input.category), link, signInUrl: `${appUrl}/signin`, reset: input.reset });
  const { sendEmail, TEAM_ESCALATION_EMAILS } = await import("../email");
  const sent = await sendEmail({ to: [input.to], subject: email.subject, html: email.html, replyTo: TEAM_ESCALATION_EMAILS[0] });
  return sent.ok ? { emailed: true } : { emailed: false, error: sent.error, link };
}
