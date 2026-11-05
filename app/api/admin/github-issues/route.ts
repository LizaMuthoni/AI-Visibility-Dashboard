// GET/POST /api/admin/github-issues - admin-only cross-category view of
// every fix pushed to GitHub as an issue (moved here from the client-facing
// Fix list, which only ever linked out to the real repo - not something a
// client should be able to navigate to). Also lets an admin create an issue
// for any fix that doesn't have one yet, from any category, in one place.
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { listCategories } from "@/lib/metrics";
import { getFixes } from "@/lib/queries";
import { createGithubIssue } from "@/lib/githubDispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const onlyCategory = req.nextUrl.searchParams.get("category");

  try {
    const categories = await listCategories();
    const scoped = onlyCategory ? categories.filter((c) => c.slug === onlyCategory) : categories;

    const results = await Promise.all(
      scoped.map(async (c) => {
        const fixes = await getFixes(c.slug);
        return {
          category: c.slug,
          brand: c.brand,
          fixes: fixes.map((f) => ({
            id: f.id,
            title: f.title,
            action: f.action,
            status: f.status,
            issue_url: f.issue_url,
          })),
        };
      })
    );

    return NextResponse.json({ ok: true, categories: results });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAdmin();
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const body = await req.json().catch(() => null);
  const category = typeof body?.category === "string" ? body.category.trim() : "";
  const fixTitle = typeof body?.fixTitle === "string" ? body.fixTitle.trim() : "";
  const action = typeof body?.action === "string" ? body.action : "";
  if (!category || !fixTitle) {
    return NextResponse.json({ ok: false, error: "category and fixTitle are required" }, { status: 400 });
  }

  const result = await createGithubIssue(fixTitle, action, [category]);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 500 });
  }

  try {
    const { setFixIssueUrl } = await import("@/lib/supabase");
    await setFixIssueUrl(category, fixTitle, result.url);
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }

  return NextResponse.json({ ok: true, url: result.url });
}
