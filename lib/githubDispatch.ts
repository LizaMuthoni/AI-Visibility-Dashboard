// Fires a GitHub Actions repository_dispatch event - the Cloudflare-safe way
// to kick off an ingest/aggregate run, since that work needs a local
// filesystem (data/sessions/**) and better-sqlite3, neither of which exist
// in a Workers isolate. Used by both /api/trigger-refresh (Agents page
// Search) and /api/refresh (Sidebar "Refresh data") when running where
// local ingest isn't possible.
import { getEnv } from "./env";
export async function dispatchRefreshWorkflow(
  category: string,
  eventType: string = "refresh-category"
): Promise<{ ok: true } | { ok: false; error: string }> {
  const token = getEnv("GH_DISPATCH_TOKEN");
  const repo = getEnv("GH_REPO") || "LizaMuthoni/AI-Visibility-Dashboard";

  if (!token) {
    return { ok: false, error: "GH_DISPATCH_TOKEN is not configured on the server." };
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        // GitHub returns 403 without a User-Agent header - Cloudflare
        // Workers' fetch doesn't set one by default like Node's does.
        "User-Agent": "agentsq-dashboard",
      },
      body: JSON.stringify({ event_type: eventType, client_payload: { category } }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, error: `GitHub API returned ${res.status}: ${text}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** True when running somewhere with a real local filesystem + native
 *  modules (local dev, Vercel's Node Functions) - false on Cloudflare
 *  Workers, where ingest/aggregate must be dispatched to GitHub Actions
 *  instead. Set CLOUDFLARE_WORKER=true in the Cloudflare deployment's vars. */
export function canIngestLocally(): boolean {
  return getEnv("CLOUDFLARE_WORKER") !== "true";
}

/** Creates a real GitHub issue (reuses the same GH_DISPATCH_TOKEN already
 *  configured for workflow dispatch - a PAT with `repo` scope can also
 *  create issues) so a fix can be pushed into a real tracker with one
 *  click instead of only ever living in this dashboard. */
export async function createGithubIssue(
  title: string,
  body: string,
  labels?: string[]
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const token = getEnv("GH_DISPATCH_TOKEN");
  const repo = getEnv("GH_REPO") || "LizaMuthoni/AI-Visibility-Dashboard";

  if (!token) {
    return { ok: false, error: "GH_DISPATCH_TOKEN is not configured on the server." };
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "agentsq-dashboard",
      },
      body: JSON.stringify({ title, body, labels }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, error: `GitHub API returned ${res.status}: ${text}` };
    }
    const json = (await res.json()) as { html_url: string };
    return { ok: true, url: json.html_url };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
