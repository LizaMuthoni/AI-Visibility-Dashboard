// Proactive visibility alerts - compares each category's latest two
// metrics_snapshots (see lib/supabase.ts's insertMetricsSnapshot, written
// every aggregate run) and pushes a Slack message (if connected) and/or
// team email digest when the brand's visibility drops meaningfully,
// instead of requiring someone to open Context Manager and ask.
import { getEnv } from "./env";

const DROP_THRESHOLD = 0.05; // 5 percentage points

async function postSlackMessage(category: string, text: string): Promise<void> {
  try {
    const { requestAction } = await import("./actionService");
    await requestAction({
      category,
      actionType: "slack_message",
      payload: { text },
      actor: { id: null, role: "system", category, label: "visibility alert" },
    });
  } catch {
    // Non-fatal - the email digest still goes out even if Slack request logging fails.
  }
}

export interface AlertCheckResult {
  category: string;
  alerted: boolean;
  reason?: string;
}

/** Compares the two most recent snapshots for one category - alerts if
 *  brand_first_pct or brand_seen_pct dropped by DROP_THRESHOLD or more.
 *  Returns alerted:false (not an error) when there's not enough history
 *  yet or nothing notable changed. */
export async function checkVisibilityAlerts(category: string): Promise<AlertCheckResult> {
  if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return { category, alerted: false };
  }

  const { getMetricsSnapshots } = await import("./supabase");
  const { getCategory } = await import("./queries");
  const categoryRow = await getCategory(category);
  const brand = categoryRow?.brand ?? category;

  const snapshots = await getMetricsSnapshots(category, 2);
  if (snapshots.length < 2) return { category, alerted: false };

  const [previous, latest] = snapshots;
  const firstDrop = previous.brand_first_pct - latest.brand_first_pct;
  const seenDrop = previous.brand_seen_pct - latest.brand_seen_pct;

  if (firstDrop < DROP_THRESHOLD && seenDrop < DROP_THRESHOLD) {
    return { category, alerted: false };
  }

  const reason =
    firstDrop >= DROP_THRESHOLD
      ? `installed rate dropped ${Math.round(firstDrop * 100)} points (${Math.round(previous.brand_first_pct * 100)}% -> ${Math.round(latest.brand_first_pct * 100)}%)`
      : `mentions (installed or considered) dropped ${Math.round(seenDrop * 100)} points (${Math.round(previous.brand_seen_pct * 100)}% -> ${Math.round(latest.brand_seen_pct * 100)}%)`;

  const message = `Visibility alert for ${brand}: ${reason}. Check Context Manager for details.`;

  await Promise.all([
    postSlackMessage(category, message),
    (async () => {
      try {
        const { requestAction } = await import("./actionService");
        await requestAction({
          category,
          actionType: "help_email",
          payload: { subject: `Visibility drop: ${brand}`, html: `<p>${message}</p>` },
          actor: { id: null, role: "system", category, label: "visibility alert" },
        });
      } catch {
        // The action executor owns delivery; no direct send bypasses the audit trail.
      }
    })(),
  ]);

  return { category, alerted: true, reason };
}
