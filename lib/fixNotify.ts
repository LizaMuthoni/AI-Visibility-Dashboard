// Fix notifications (IMP-08): records each fix event once in
// fix_notifications, then sends it straight away, holds it for the daily
// digest, or drops it, per the client's settings (lib/fixNotifications.ts).
// Every message goes out as an action (client_notification email, and
// slack_message when they want Slack and it's connected), so it's in the
// audit trail. Notifying never throws: it must not break the change that
// triggered it.
import { supabase, getIntegrationAccessToken, getIntegrationConfig } from "./supabase";
import { getEnv } from "./env";
import {
  DEFAULT_NOTIFY_SETTINGS,
  NOTIFY_MODES,
  digestEmail,
  eventEmail,
  eventSlackText,
  notifyRecipients,
  type FixEvent,
  type NotifyKind,
  type NotifyMode,
  type NotifySettings,
} from "./fixNotifications";

function appUrl(): string {
  return (getEnv("APP_URL") || "https://app.agentsq.co").replace(/\/+$/, "");
}

const actor = (category: string) => ({ id: null, role: "system" as const, category, label: "fix notification" });

export async function getNotifySettings(category: string): Promise<NotifySettings> {
  const { data, error } = await supabase
    .from("category_preferences")
    .select("notify_mode, notify_emails, notify_slack")
    .eq("category", category)
    .maybeSingle();
  if (error || !data) return DEFAULT_NOTIFY_SETTINGS;
  const mode = NOTIFY_MODES.includes(data.notify_mode as NotifyMode) ? (data.notify_mode as NotifyMode) : "immediate";
  const emails = String(data.notify_emails ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  return { mode, emails, slack: data.notify_slack !== false };
}

export async function saveNotifySettings(category: string, settings: NotifySettings): Promise<void> {
  const { error } = await supabase.from("category_preferences").upsert(
    {
      category,
      notify_mode: settings.mode,
      notify_emails: settings.emails.join(",") || null,
      notify_slack: settings.slack,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "category" }
  );
  if (error) {
    throw new Error(/notify_/.test(error.message) ? "Notification settings need the latest database migration to be applied." : error.message);
  }
}

/** The people invited to this category's login (ADM-03), the default recipients. */
export async function invitedEmails(category: string): Promise<string[]> {
  const { data } = await supabase.from("access_requests").select("email").eq("category", category).eq("status", "invited");
  return (data ?? []).map((r) => String(r.email));
}

async function brandOf(category: string): Promise<string> {
  const { data } = await supabase.from("categories").select("brand").eq("slug", category).maybeSingle();
  return (data?.brand as string | undefined) ?? category;
}

async function slackReady(category: string): Promise<boolean> {
  try {
    const [token, config] = await Promise.all([getIntegrationAccessToken(category, "slack"), getIntegrationConfig(category, "slack")]);
    return !!token && typeof config.channel_id === "string" && config.channel_id.trim().length > 0;
  } catch {
    return false;
  }
}

/** Sends one message by email and, if wanted, Slack. Returns what happened, for fix_notifications.delivery. */
async function deliver(
  category: string,
  fixTitle: string | null,
  message: { subject: string; html: string; slack: string },
  settings: NotifySettings
): Promise<string> {
  const { requestAction } = await import("./actionService");
  const parts: string[] = [];
  const to = notifyRecipients(settings, await invitedEmails(category));
  if (to.length > 0) {
    const { request } = await requestAction({
      category,
      fixTitle,
      actionType: "client_notification",
      payload: { to, subject: message.subject, html: message.html },
      actor: actor(category),
    });
    parts.push(`email ${request.state === "succeeded" ? "sent" : request.state}`);
  } else {
    parts.push("no email address");
  }
  if (settings.slack && (await slackReady(category))) {
    const { request } = await requestAction({ category, fixTitle, actionType: "slack_message", payload: { text: message.slack }, actor: actor(category) });
    parts.push(`slack ${request.state === "succeeded" ? "sent" : request.state}`);
  }
  return parts.join(", ");
}

/** Tells the client about one fix event, once. */
export async function notifyFixEvent(event: FixEvent): Promise<void> {
  try {
    const settings = await getNotifySettings(event.category);
    const off = settings.mode === "off";
    const { data, error } = await supabase
      .from("fix_notifications")
      .insert({
        category: event.category,
        fix_title: event.fixTitle,
        kind: event.kind,
        event_key: event.eventKey,
        summary: event.summary,
        ...(off ? { sent_at: new Date().toISOString(), delivery: "off" } : {}),
      })
      .select("id")
      .single();
    // Already recorded (the same event again), or the table isn't migrated yet:
    // either way, nothing is sent, so a message never goes out twice.
    if (error || !data || settings.mode !== "immediate") return;

    const brand = await brandOf(event.category);
    const email = eventEmail(event, appUrl(), brand);
    const delivery = await deliver(event.category, event.fixTitle, { ...email, slack: eventSlackText(event, appUrl()) }, settings);
    await supabase.from("fix_notifications").update({ sent_at: new Date().toISOString(), delivery }).eq("id", data.id);
  } catch {
    // Best effort: the change that triggered this has already happened.
  }
}

/** Sends each category's waiting events as one digest (the daily job). Events
 *  wait when the client chose a digest, or switched to one with some queued. */
export async function sendDailyDigests(onlyCategory?: string): Promise<{ category: string; events: number; delivery: string }[]> {
  let query = supabase.from("fix_notifications").select("id, category, fix_title, kind, event_key, summary, created_at").is("sent_at", null).order("created_at");
  if (onlyCategory) query = query.eq("category", onlyCategory);
  const { data, error } = await query;
  if (error) throw new Error(`Failed to load waiting notifications: ${error.message}`);

  const byCategory = new Map<string, { id: number; event: FixEvent }[]>();
  for (const r of data ?? []) {
    const list = byCategory.get(r.category as string) ?? [];
    list.push({
      id: r.id as number,
      event: { category: r.category as string, fixTitle: r.fix_title as string, kind: r.kind as NotifyKind, eventKey: r.event_key as string, summary: r.summary as string },
    });
    byCategory.set(r.category as string, list);
  }

  const results: { category: string; events: number; delivery: string }[] = [];
  for (const [category, rows] of byCategory) {
    const settings = await getNotifySettings(category);
    let delivery = "off";
    if (settings.mode !== "off") {
      const events = rows.map((r) => r.event);
      const email = digestEmail(events, appUrl(), await brandOf(category));
      const list = `${appUrl()}/fixes?${new URLSearchParams({ category })}`;
      const slack = `${events.length} fix update${events.length === 1 ? "" : "s"} today: ${events.map((e) => `"${e.fixTitle}"`).join(", ")}. ${list}`;
      delivery = `digest: ${await deliver(category, null, { ...email, slack }, settings)}`;
    }
    await supabase
      .from("fix_notifications")
      .update({ sent_at: new Date().toISOString(), delivery })
      .in(
        "id",
        rows.map((r) => r.id)
      );
    results.push({ category, events: rows.length, delivery });
  }
  return results;
}
