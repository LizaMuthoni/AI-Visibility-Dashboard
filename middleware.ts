// Gates every dashboard route behind sign-in, and - for client accounts -
// auto-corrects the `category` query param on page navigations so a client
// can never land on another brand's dashboard just by editing the URL.
// This is UX/defense-in-depth; the actual enforcement for API routes lives
// in each route handler via lib/auth/session.ts's resolveCategory(), since
// middleware can't safely rewrite a POST body.
import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/auth/session";

const PUBLIC_PAGES = new Set(["/", "/features", "/signin", "/study"]);
const PUBLIC_API_PREFIXES = ["/api/auth/"];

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

  const session = await getSessionFromRequest(req);

  if (!session) {
    if (isApi) {
      return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
    }
    const signInUrl = new URL("/signin", req.url);
    signInUrl.searchParams.set("next", pathname + req.nextUrl.search);
    return NextResponse.redirect(signInUrl);
  }

  if (pathname.startsWith("/admin") && session.role !== "admin") {
    if (isApi) {
      return NextResponse.json({ ok: false, error: "Admin access required." }, { status: 403 });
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
