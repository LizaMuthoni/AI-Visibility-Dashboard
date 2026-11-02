// GET /api/export/report?category=X&format=csv - "command center" export
// (client feedback item 2: "export reports"). Bundles the overview, top
// vendor visibility, top sources, and fix list into one CSV download.
import { NextRequest, NextResponse } from "next/server";
import { getOverview, getVisibility, getSources } from "@/lib/metrics";
import { getFixes } from "@/lib/queries";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function csvEscape(value: string | number): string {
  const s = String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows: (string | number)[][]): string {
  return rows.map((row) => row.map(csvEscape).join(",")).join("\n");
}

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const [overview, visibility, sources, fixes] = await Promise.all([
    getOverview(category),
    getVisibility(category),
    getSources(category),
    getFixes(category),
  ]);

  const lines: string[] = [];

  lines.push("Overview");
  lines.push(toCsv([["Brand", "Installed first %", "Seen %", "Sessions", "Buyer questions", "Sites read"]]));
  if (overview) {
    lines.push(
      toCsv([
        [
          overview.brand_name,
          Math.round(overview.brand_first_pct * 100),
          Math.round(overview.brand_seen_pct * 100),
          overview.n_sessions,
          overview.n_questions,
          overview.n_sites_read,
        ],
      ])
    );
  }
  lines.push("");

  lines.push("Visibility by vendor");
  lines.push(toCsv([["Vendor", "Role", "Installed first %", "Seen %", "SOV %"]]));
  lines.push(toCsv(visibility.map((v) => [v.name, v.role, Math.round(v.first_pct * 100), Math.round(v.seen_pct * 100), Math.round(v.sov_pct * 100)])));
  lines.push("");

  lines.push("Top sources");
  lines.push(toCsv([["Domain", "% of sessions", "n pages", "% cited"]]));
  lines.push(
    toCsv(sources.slice(0, 25).map((s) => [s.domain, Math.round(s.pct_sessions * 100), s.n_pages, Math.round(s.pct_cited * 100)]))
  );
  lines.push("");

  lines.push("Fix list");
  lines.push(toCsv([["Rank", "Title", "Action", "Status", "Uplift estimate"]]));
  lines.push(toCsv(fixes.map((f) => [f.rank, f.title, f.action, f.status, f.uplift_estimate ?? ""])));

  const csv = lines.join("\n");

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${category}-report.csv"`,
    },
  });
}
