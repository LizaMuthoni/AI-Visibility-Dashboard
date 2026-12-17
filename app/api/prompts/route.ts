// POST /api/prompts - a client (or the team) edits their prompts (JA-09):
//   { category, action: "edit", questionId, phrasings: { a?, b?, c? }, intent? }
//   { category, action: "add", vertical, phrasings: { a?, b?, c? }, intent? }
//   { category, action: "off" | "on", questionId }
// Saved in prompt_overrides; the Prompts page shows it straight away and the
// next run uses it (runner/*.ts read lib/promptOverridesServer.ts). Read-only
// logins are refused by the middleware.
import { NextRequest, NextResponse } from "next/server";
import { requireCategory, requireSession, authErrorResponse } from "@/lib/auth/session";
import { getQuestions, getVerticals } from "@/lib/queries";
import { loadPromptOverrides, savePromptOverride } from "@/lib/promptOverridesServer";
import { applyPromptOverrides, newPromptId, phrasingProblem, PROMPT_PHRASINGS, type PromptOverride, type PromptPhrasing } from "@/lib/promptOverrides";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

function readPhrasings(input: unknown): Partial<Record<PromptPhrasing, string | null>> {
  const out: Partial<Record<PromptPhrasing, string | null>> = {};
  if (!input || typeof input !== "object") return out;
  for (const k of PROMPT_PHRASINGS) {
    const v = (input as Record<string, unknown>)[k];
    if (typeof v === "string") out[k] = v.trim() || null;
  }
  return out;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  let category: string;
  let who: string;
  try {
    category = await requireCategory(typeof body?.category === "string" ? body.category : null);
    const session = await requireSession();
    who = session.email || session.userId;
  } catch (err) {
    const auth = authErrorResponse(err);
    return NextResponse.json(auth?.body ?? { ok: false, error: "Unexpected error" }, { status: auth?.status ?? 500 });
  }

  const action = body?.action;
  const intent = typeof body?.intent === "string" ? body.intent.trim().slice(0, 200) || null : null;
  try {
    const [questions, overrides, verticals] = await Promise.all([getQuestions(category), loadPromptOverrides(category), getVerticals(category)]);
    const prompts = applyPromptOverrides(questions, overrides, { includeOff: true });
    const existing = new Map(overrides.map((o) => [o.question_id, o]));
    const base = (id: string): Omit<PromptOverride, "updated_at"> => {
      const o = existing.get(id);
      return o
        ? { ...o, updated_by: who }
        : { question_id: id, kind: "edit", vertical: null, intent: null, phrasing_a: null, phrasing_b: null, phrasing_c: null, disabled: false, updated_by: who };
    };

    if (action === "add") {
      const vertical = typeof body?.vertical === "string" ? body.vertical : "";
      if (!verticals.some((v) => v.slug === vertical)) return bad("Pick one of this study's scenarios.");
      const phrasings = readPhrasings(body?.phrasings);
      const problem = phrasingProblem(phrasings);
      if (problem) return bad(problem);
      const id = newPromptId(vertical, prompts.map((p) => p.id));
      await savePromptOverride(category, {
        question_id: id,
        kind: "add",
        vertical,
        intent,
        phrasing_a: phrasings.a ?? null,
        phrasing_b: phrasings.b ?? null,
        phrasing_c: phrasings.c ?? null,
        disabled: false,
        updated_by: who,
      });
      return NextResponse.json({ ok: true, id });
    }

    const questionId = typeof body?.questionId === "string" ? body.questionId : "";
    const prompt = prompts.find((p) => p.id === questionId);
    if (!prompt) return bad("No such prompt in this study.", 404);

    if (action === "off" || action === "on") {
      await savePromptOverride(category, { ...base(questionId), disabled: action === "off" });
      return NextResponse.json({ ok: true });
    }

    if (action === "edit") {
      const phrasings = readPhrasings(body?.phrasings);
      const merged = { a: phrasings.a !== undefined ? phrasings.a : prompt.phrasing_a, b: phrasings.b !== undefined ? phrasings.b : prompt.phrasing_b, c: phrasings.c !== undefined ? phrasings.c : prompt.phrasing_c };
      const problem = phrasingProblem(merged);
      if (problem) return bad(problem);
      const current = base(questionId);
      await savePromptOverride(category, {
        ...current,
        intent: intent ?? current.intent,
        phrasing_a: merged.a,
        phrasing_b: merged.b,
        phrasing_c: merged.c,
      });
      return NextResponse.json({ ok: true });
    }

    return bad("action must be edit, add, off or on.");
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
