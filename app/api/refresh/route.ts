// POST /api/refresh - re-runs ingest + aggregate for a category so the
// "Refresh data" button in the sidebar can pull in newly arrived session
// files without leaving the browser, then mirrors the raw data to Supabase.
// Body: { category?: string }.

import { NextRequest, NextResponse } from "next/server";
import { canIngestLocally, dispatchRefreshWorkflow, refreshFailedMessage } from "@/lib/githubDispatch";
import { requireCategory, authErrorResponse, requireSession } from "@/lib/auth/session";
import { auditInternalAction, requestAction } from "@/lib/actionService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let requestedCategory: string | null = null;
  try {
    const body = await req.json();
    if (body && typeof body.category === "string" && body.category.trim()) {
      requestedCategory = body.category.trim();
    }
  } catch {
    requestedCategory = req.nextUrl.searchParams.get("category");
  }

  let category: string;
  try {
    category = await requireCategory(requestedCategory);
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  // On Cloudflare Workers there's no local data/sessions filesystem or
  // better-sqlite3, so ingest/aggregate can't run in-process - dispatch the
  // same GitHub Actions workflow the Agents page Search button uses instead.
  // Dynamic imports below so better-sqlite3 (loaded transitively via
  // scripts/ingest.ts -> lib/db.ts) is never even required on that path -
  // its native binary can't load in a Workers isolate.
  if (!canIngestLocally()) {
    const session = await requireSession();
    const result = await requestAction({ category, actionType: "refresh_dispatch", payload: {}, actor: { id: session.userId, role: session.role, category: session.category, label: session.email } });
    if (result.request.state !== "succeeded") {
      const rawError = String(result.request.execution_result?.error ?? "Refresh dispatch failed");
      console.error(`Refresh dispatch failed for ${category}: ${rawError}`);
      // D-02: the client sees a plain message; the team gets the reason.
      const { alertRefreshFailed } = await import("@/lib/refreshAlerts");
      await alertRefreshFailed({ category, stage: "start", reason: rawError, who: session.email || session.userId });
      return NextResponse.json({ ok: false, error: refreshFailedMessage(rawError, session.role) }, { status: 500 });
    }
    return NextResponse.json({ ok: true, category, queued: true, request: result.request });
  }

  try {
    const { ingestCategory } = await import("@/scripts/ingest");
    const { aggregateCategory } = await import("@/scripts/aggregate");
    const { loadPromptOverrides } = await import("@/lib/promptOverridesServer");
    const ingestResult = ingestCategory(category, await loadPromptOverrides(category));
    await aggregateCategory(category);
    const session = await requireSession();
    await auditInternalAction({
      category,
      actionType: "local_refresh",
      eventType: "refresh_succeeded",
      actor: { id: session.userId, role: session.role, category: session.category, label: session.email },
      details: { ingested: ingestResult.ingested, skipped: ingestResult.skipped },
    });

    let supabaseSynced = false;
    try {
      const { syncCategoryRawDataToSupabase } = await import("@/lib/syncRawData");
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
    const { alertRefreshFailed } = await import("@/lib/refreshAlerts");
    const session = await requireSession().catch(() => null);
    await alertRefreshFailed({ category, stage: "run", reason: `Local ingest or aggregate failed: ${err instanceof Error ? err.message : String(err)}`, who: session?.email ?? null });
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

/** GET /api/refresh?category=X - current metrics computed_at, polled by the
 *  sidebar after a queued (GitHub Actions) refresh so it can tell the user
 *  when new data has actually landed instead of requiring a manual reload. */
export async function GET(req: NextRequest) {
  let category: string;
  try {
    category = await requireCategory(req.nextUrl.searchParams.get("category"));
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  try {
    const { getMetricsComputedAt } = await import("@/lib/queries");
    const computedAt = await getMetricsComputedAt(category);
    return NextResponse.json({ ok: true, computedAt });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

