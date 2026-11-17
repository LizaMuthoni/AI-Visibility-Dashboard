// Client-facing notifications for approval-policy changes made on the
// client's behalf (T-05: admin-enabled delegation must notify the client).
import { sendEmail } from "./email";
import { supabase } from "./supabase";
import type { ActionPolicy } from "./actionCore";

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Every client login for the category (role=client in app_metadata). */
async function clientEmailsForCategory(category: string): Promise<string[]> {
  const emails = new Set<string>();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Failed to list users: ${error.message}`);
    for (const user of data.users) {
      const meta = user.app_metadata ?? {};
      if (meta.role === "client" && meta.category === category && user.email) emails.add(user.email);
    }
    if (data.users.length < 200) break;
  }
  return [...emails];
}

/** Best effort: returns how many clients were emailed and never throws. */
export async function notifyClientsOfAdminDelegation(
  category: string,
  delegation: NonNullable<ActionPolicy["delegation"]>,
  adminEmail: string
): Promise<{ sent: number; error?: string }> {
  try {
    const to = await clientEmailsForCategory(category);
    if (to.length === 0) return { sent: 0, error: "No client logins found for this category." };
    const roles = delegation.roles.join(" and ");
    const result = await sendEmail({
      to,
      subject: "Agent Squared: delegated approval was enabled for your account",
      html: `<p>An Agent Squared admin (${escapeHtml(adminEmail)}) enabled delegated approval for <strong>${escapeHtml(category)}</strong>.</p>
<p>The ${escapeHtml(roles)} role can now approve outbound actions (report exports and Slack alerts) on your behalf.</p>
<p>Reference: ${escapeHtml(delegation.reference)}</p>
<p>You can turn this off at any time in the Approvals page.</p>`,
    });
    return result.ok ? { sent: to.length } : { sent: 0, error: result.error };
  } catch (err) {
    return { sent: 0, error: err instanceof Error ? err.message : String(err) };
  }
}
