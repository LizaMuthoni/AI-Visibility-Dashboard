// POST /api/refresh - re-runs ingest + aggregate for a category so the
// "Refresh data" button in the sidebar can pull in newly arrived session
// files without leaving the browser, then mirrors the raw data to Supabase.
// Body: { category?: string }.

import { NextRequest, NextResponse } from "next/server";
import { ingestCategory } from "@/scripts/ingest";
import { aggregateCategory } from "@/scripts/aggregate";
import { syncCategoryRawDataToSupabase } from "@/lib/syncRawData";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let category = "cloudinary";
  try {
    const body = await req.json();
    if (body && typeof body.category === "string" && body.category.trim()) {
      category = body.category.trim();
    }
  } catch {
    const fromQuery = req.nextUrl.searchParams.get("category");
    if (fromQuery) category = fromQuery;
  }

  try {
    const ingestResult = ingestCategory(category);
    await aggregateCategory(category);

    let supabaseSynced = false;
    try {
      const result = await syncCategoryRawDataToSupabase(category);
      supabaseSynced = result.synced;
    } catch {
      // Non-fatal - the local ingest/aggregate already succeeded.
    }

    return NextResponse.json({
      ok: true,
      category,
      n_sessions: ingestResult.ingested,
      n_skipped: ingestResult.skipped,
      supabase_synced: supabaseSynced,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

