// GET /api/export/report?category=X&format=csv|pdf - "command center"
// export (client feedback item 2: "export reports"). Bundles the overview,
// vendor visibility, top sources, fix list, and session-level test results
// into one download.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, authErrorResponse } from "@/lib/auth/session";
import { getReportData, buildReportRows, rowsToCsv, buildReportPdf } from "@/lib/reportExport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const format = req.nextUrl.searchParams.get("format") === "pdf" ? "pdf" : "csv";
  const data = await getReportData(category);
  const title = `${data.overview?.brand_name ?? category} visibility report`;

  if (format === "pdf") {
    const pdfBytes = await buildReportPdf(data, title);
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${category}-report.pdf"`,
      },
    });
  }

  const csv = rowsToCsv(buildReportRows(data));
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${category}-report.csv"`,
    },
  });
}
