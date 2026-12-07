// POST /api/public/access-request - the Request access form, on the app's own
// /request-access page and on the marketing website (J-05, used by J-04).
// Takes JSON ({full_name, email, company, website, note, trap}) and answers
// like the study form ({ok: true} or {ok: false, error, fields}).
//
// Handled the same way as /api/public/study-request: only the app itself and
// our sites may post, the request is stored before it is emailed to the team
// (a failed email leaves emailed_at empty), each IP may send
// ACCESS_REQUESTS_PER_HOUR an hour, and a filled honeypot gets a fake success.
import { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { acceptsOrigin, accessRequestEmail, corsHeaders, validateAccessRequest } from "@/lib/publicApi";
import { hashIssuedToken } from "@/lib/secretCrypto";
import { accessRequestsInboxUrl } from "@/lib/accessRequests";

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get("origin"), getEnv("PUBLIC_SITE_ORIGINS")) });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const headers = corsHeaders(origin, getEnv("PUBLIC_SITE_ORIGINS"));
  const reply = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers });

  if (!acceptsOrigin(origin, req.headers.get("host"), getEnv("PUBLIC_SITE_ORIGINS"))) {
    return reply({ ok: false, error: "Requests from this site aren't accepted." }, 403);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return reply({ ok: false, error: "The request must be JSON." }, 400);
  }

  const result = validateAccessRequest(body);
  if (!result.ok && result.spam) return reply({ ok: true });
  if (!result.ok) return reply({ ok: false, error: result.error, fields: result.fields }, 400);

  try {
    const { countRecentAccessRequests, insertAccessRequest, markAccessRequestEmailed, ACCESS_REQUESTS_PER_HOUR } = await import("@/lib/supabase");
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    const ipHash = ip ? await hashIssuedToken(`access-request:${ip}`) : null;
    if (ipHash) {
      const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      if ((await countRecentAccessRequests(ipHash, since)) >= ACCESS_REQUESTS_PER_HOUR) {
        return reply({ ok: false, error: "Too many requests from your network. Please try again in an hour." }, 429);
      }
    }

    const id = await insertAccessRequest({ ...result.request, origin, ip_hash: ipHash });

    const { sendEmail, TEAM_ESCALATION_EMAILS } = await import("@/lib/email");
    const email = accessRequestEmail(result.request, { inboxUrl: accessRequestsInboxUrl(getEnv("APP_URL") || req.nextUrl.origin) });
    const sent = await sendEmail({ to: TEAM_ESCALATION_EMAILS, subject: email.subject, html: email.html, replyTo: result.request.email });
    if (sent.ok) await markAccessRequestEmailed(id).catch(() => {});
    else console.error(`access request ${id} stored but not emailed: ${sent.error}`);

    return reply({ ok: true });
  } catch (err) {
    console.error("access request failed:", (err as Error).message);
    return reply({ ok: false, error: "Something went wrong. Please try again." }, 500);
  }
}
