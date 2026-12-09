/** Refresh failure alerts (D-02): the team email when Refresh data fails,
 *  either when it's started (the GitHub dispatch, as in JA-03, or a local
 *  ingest) or while the GitHub workflow runs. Pure - lib/refreshAlerts.ts
 *  sends it. */

export type RefreshStage = "start" | "run";

export interface RefreshFailure {
  category: string;
  stage: RefreshStage;
  /** The raw reason, for the team (never shown to clients). */
  reason: string;
  /** Who clicked Refresh data, when known. */
  who?: string | null;
  /** The failed GitHub Actions run, for a failure while running. */
  runUrl?: string | null;
}

/** One alert per client per hour, however many times Refresh data is clicked. */
export const ALERT_WINDOW_MINUTES = 60;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** What to check first, for the reasons seen so far. */
export function refreshHint(reason: string): string | null {
  const status = reason.match(/GitHub API returned (\d{3})/)?.[1];
  if (status === "404" || status === "401" || status === "403") {
    return "GitHub refused the dispatch: check that GH_REPO names the right repository and that GH_DISPATCH_TOKEN is valid and can run its workflows.";
  }
  if (/GH_DISPATCH_TOKEN|GH_REPO/.test(reason)) return "The server is missing its GitHub settings (GH_REPO, GH_DISPATCH_TOKEN).";
  if (/billing|spending limit|payment/i.test(reason)) return "GitHub Actions may be blocked by billing (see INF-03).";
  return null;
}

export function refreshFailureEmail(f: RefreshFailure): { subject: string; html: string } {
  const when = f.stage === "start" ? "couldn't be started" : "failed while running";
  const hint = refreshHint(f.reason);
  return {
    subject: `AgentSq: Refresh data failed for ${f.category}`,
    html: [
      `<p>Refresh data for <strong>${escapeHtml(f.category)}</strong> ${when}.</p>`,
      `<p>Reason: ${escapeHtml(f.reason)}</p>`,
      hint ? `<p>What to check: ${escapeHtml(hint)}</p>` : "",
      f.who ? `<p>Started by: ${escapeHtml(f.who)}</p>` : "",
      f.runUrl ? `<p><a href="${escapeHtml(f.runUrl)}">Open the failed GitHub Actions run</a></p>` : "",
      `<p style="color:#666;font-size:12px">You get at most one of these per client per hour. The client saw a plain "try again later" message.</p>`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
