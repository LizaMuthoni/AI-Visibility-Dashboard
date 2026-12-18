// Gates every dashboard route behind sign-in, and - for client accounts -
// auto-corrects the `category` query param on page navigations so a client
// can never land on another brand's dashboard just by editing the URL.
// This is UX/defense-in-depth; the actual enforcement for API routes lives
// in each route handler via lib/auth/session.ts's resolveCategory(), since
// middleware can't safely rewrite a POST body.
import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/auth/requestSession";
import { PUBLIC_SAMPLE_CATEGORY, isPublicSamplePath } from "@/lib/publicSample";
import { accessDecision, requiredAccess } from "@/lib/routeAccess";

const PUBLIC_PAGES = new Set(["/", "/features", "/signin", "/set-password", "/request-access", "/study", "/case-study/cloudinary-video"]);
const PUBLIC_API_PREFIXES = ["/api/auth/", "/api/public/"];

// Endpoints that accept a personal access token (Authorization: Bearer ...)
// as an alternative to a cookie session - e.g. VS Code's Connect Tools
// token (see /api/integrations/vscode/token), the MCP server's token (see
// /api/integrations/mcp/token), or the scheduled jobs' CRON_SECRET
// (see /api/alerts/check, /api/notifications/digest and
// /api/admin/monitoring/connections, /api/admin/monitoring/data-quality and
// /api/refresh/failed).
// The route handler itself validates the
// token/secret and 401/403s if it's wrong, so letting the request through
// here doesn't weaken enforcement.
const BEARER_TOKEN_PATHS = new Set(["/api/context-manager", "/api/alerts/check", "/api/notifications/digest", "/api/admin/monitoring/connections", "/api/admin/monitoring/data-quality", "/api/refresh/failed", "/api/mcp"]);

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PAGES.has(pathname)) return true;
  return PUBLIC_API_PREFIXES.some((p) => pathname.startsWith(p));
}

export async function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  // The MCP route also takes its token as ?token= (Claude's "Add custom connector" dialog only has a URL
  // field). The route validates it, so letting it through here doesn't weaken enforcement.
  const mcpQueryToken = pathname === "/api/mcp" && !!searchParams.get("token");
  if (BEARER_TOKEN_PATHS.has(pathname) && (req.headers.get("authorization")?.match(/^Bearer\s+.+/i) || mcpQueryToken)) {
    return NextResponse.next();
  }

  const session = await getSessionFromRequest(req);

  if (!session) {
    // The sample report: GET page views of the sample category only. Pages
    // default a missing `category` to the team's default category (AppsFlyer),
    // which is not the public sample, so a missing one is sent to the sample
    // explicitly. Any other value stays gated.
    const requestedCategory = searchParams.get("category");
    if (!isApi && req.method === "GET" && isPublicSamplePath(pathname)) {
      if (requestedCategory === PUBLIC_SAMPLE_CATEGORY) return NextResponse.next();
      if (requestedCategory === null) {
        const sampleUrl = req.nextUrl.clone();
        sampleUrl.searchParams.set("category", PUBLIC_SAMPLE_CATEGORY);
        return NextResponse.redirect(sampleUrl);
      }
    }
    if (isApi) {
      return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
    }
    const signInUrl = new URL("/signin", req.url);
    signInUrl.searchParams.set("next", pathname + req.nextUrl.search);
    return NextResponse.redirect(signInUrl);
  }

  // Who may open what is decided in one place (lib/routeAccess.ts): read-only logins and an admin
  // viewing as a client can read but never change anything, and some routes are staff or admin only.
  const decision = accessDecision(session, req.method, pathname);
  if (decision === "read-only") {
    return NextResponse.json({ ok: false, error: "This login is read-only." }, { status: 403 });
  }
  if (decision === "forbidden") {
    if (isApi) {
      const adminOnly = requiredAccess(pathname) === "admin";
      return NextResponse.json({ ok: false, error: adminOnly ? "Admin access required." : "Not available for this login." }, { status: 403 });
    }
    return NextResponse.redirect(new URL("/overview", req.url));
  }

  // Clients are locked to their one category - correct (not just hide) any
  // mismatched/missing `category` param on a page navigation so the URL
  // bar always reflects what they're actually allowed to see.
  if (!isApi && session.role === "client" && session.category) {
    const requested = searchParams.get("category");
    if (requested !== session.category) {
      const corrected = new URL(req.url);
      corrected.searchParams.set("category", session.category);
      return NextResponse.redirect(corrected);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
