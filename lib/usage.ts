// IMP-12: usage analytics. The browser reports each page a signed-in person opens
// (components/UsageTracker.tsx -> /api/usage); the admin Overview reads it back here.
// buildUsage() is pure so it can be tested; the loader tolerates the page_views table not
// being migrated yet.

export interface RawPageView {
  user_id: string;
  role: string;
  category: string | null;
  path: string;
  created_at: string;
}

export interface UsageRow {
  category: string;
  brand: string;
  /** Page opens by client logins in the last 7 days. */
  views7d: number;
  views30d: number;
  /** Different client logins that opened at least one page in the last 7 / 30 days. */
  activeUsers7d: number;
  activeUsers30d: number;
  lastSeenAt: string | null;
  topPages: { path: string; views: number }[];
}

export interface Usage {
  available: boolean;
  rows: UsageRow[];
  /** Staff (admin, team, read-only) opens in the last 7 days, kept apart from client usage. */
  staffViews7d: number;
}

const DAY = 24 * 60 * 60 * 1000;

/** The path without ids, so /sessions/abc123 and /sessions/def456 count as one page. */
export function normalisePath(path: string): string {
  const clean = path.split("?")[0].split("#")[0].slice(0, 200) || "/";
  return clean
    .split("/")
    .map((seg) => (/^[0-9a-f]{8,}$/i.test(seg) || /^\d+$/.test(seg) ? ":id" : seg))
    .join("/");
}

export function buildUsage(views: RawPageView[], categories: { slug: string; brand: string }[], now = new Date()): Usage {
  const t = now.getTime();
  const clientViews = views.filter((v) => v.role === "client");
  const staffViews7d = views.filter((v) => v.role !== "client" && t - Date.parse(v.created_at) <= 7 * DAY).length;
  const rows = categories.map((c) => {
    const mine = clientViews.filter((v) => v.category === c.slug);
    const within = (days: number) => mine.filter((v) => t - Date.parse(v.created_at) <= days * DAY);
    const w7 = within(7);
    const w30 = within(30);
    const pageCount = new Map<string, number>();
    for (const v of w30) pageCount.set(normalisePath(v.path), (pageCount.get(normalisePath(v.path)) ?? 0) + 1);
    const topPages = [...pageCount.entries()]
      .map(([path, n]) => ({ path, views: n }))
      .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path))
      .slice(0, 3);
    const last = mine.reduce<string | null>((m, v) => (!m || v.created_at > m ? v.created_at : m), null);
    return {
      category: c.slug,
      brand: c.brand,
      views7d: w7.length,
      views30d: w30.length,
      activeUsers7d: new Set(w7.map((v) => v.user_id)).size,
      activeUsers30d: new Set(w30.map((v) => v.user_id)).size,
      lastSeenAt: last,
      topPages,
    };
  });
  rows.sort((a, b) => b.views30d - a.views30d || a.brand.localeCompare(b.brand));
  return { available: true, rows, staffViews7d };
}

export async function recordPageView(view: { userId: string; role: string; category: string | null; path: string }): Promise<void> {
  const { supabase } = await import("./supabase");
  const { error } = await supabase
    .from("page_views")
    .insert({ user_id: view.userId, role: view.role, category: view.category, path: view.path.slice(0, 200) });
  if (error) throw new Error(error.message);
  // About one write in a hundred also removes rows older than 90 days, so there is no separate cron job.
  if (Math.random() < 0.01) {
    await supabase.from("page_views").delete().lt("created_at", new Date(Date.now() - 90 * DAY).toISOString());
  }
}

export async function loadUsage(categories: { slug: string; brand: string }[]): Promise<Usage> {
  const { supabase, fetchAllRows } = await import("./supabase");
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  try {
    const views = await fetchAllRows<RawPageView>((from, to) =>
      supabase.from("page_views").select("user_id, role, category, path, created_at").gte("created_at", since).range(from, to)
    );
    return buildUsage(views, categories);
  } catch {
    // page_views is not migrated yet.
    return { available: false, rows: [], staffViews7d: 0 };
  }
}
