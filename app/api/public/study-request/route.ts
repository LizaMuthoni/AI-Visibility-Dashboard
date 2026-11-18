// POST /api/public/study-request - the marketing website's category study
// form (T-14), replacing Base44's submitStudyRequest. Takes the same JSON
// ({full_name, email, company, website, category, competitors, questions,
// trap}) and answers the same way ({ok: true} or {ok: false, error}), so the
// website only changes its endpoint URL.
//
// The request is stored first and then emailed to the team; a failed email
// doesn't lose the request (emailed_at stays empty). Each IP may send
// STUDY_REQUESTS_PER_HOUR requests an hour, and a filled honeypot gets a fake
// success so bots don't learn they were caught.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { corsHeaders, allowedOrigin, studyRequestEmail, validateStudyRequest } from "@/lib/publicApi";
import { hashIssuedToken } from "@/lib/secretCrypto";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get("origin"), getEnv("PUBLIC_SITE_ORIGINS")) });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const headers = corsHeaders(origin, getEnv("PUBLIC_SITE_ORIGINS"));
  const reply = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers });

  // Browsers always send Origin on a cross-site POST; refuse sites that
  // aren't ours rather than store requests they relay.
  if (origin && !allowedOrigin(origin, getEnv("PUBLIC_SITE_ORIGINS"))) {
    return reply({ ok: false, error: "Requests from this site aren't accepted." }, 403);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return reply({ ok: false, error: "The request must be JSON." }, 400);
  }

  const result = validateStudyRequest(body);
  if (!result.ok && result.spam) return reply({ ok: true });
  if (!result.ok) return reply({ ok: false, error: result.error, fields: result.fields }, 400);

  try {
    const { countRecentStudyRequests, insertStudyRequest, markStudyRequestEmailed, STUDY_REQUESTS_PER_HOUR } = await import("@/lib/supabase");
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    const ipHash = ip ? await hashIssuedToken(`study-request:${ip}`) : null;
    if (ipHash) {
      const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      if ((await countRecentStudyRequests(ipHash, since)) >= STUDY_REQUESTS_PER_HOUR) {
        return reply({ ok: false, error: "Too many requests from your network. Please try again in an hour." }, 429);
      }
    }

    const id = await insertStudyRequest({ ...result.request, origin, ip_hash: ipHash });

    const { sendEmail, TEAM_ESCALATION_EMAILS } = await import("@/lib/email");
    const email = studyRequestEmail(result.request);
    const sent = await sendEmail({ to: TEAM_ESCALATION_EMAILS, subject: email.subject, html: email.html, replyTo: result.request.email });
    if (sent.ok) await markStudyRequestEmailed(id).catch(() => {});
    else console.error(`study request ${id} stored but not emailed: ${sent.error}`);

    return reply({ ok: true });
  } catch (err) {
    console.error("study request failed:", (err as Error).message);
    return reply({ ok: false, error: "Something went wrong. Please try again." }, 500);
  }
}
