// GET /api/integrations/[provider]/callback - the OAuth redirect target.
// Exchanges the authorization code for a token, saves the connection, and
// sends the browser back to Context Manager with a success/error flag so
// the UI can show "Connected to X!".
import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import { NextRequest, NextResponse } from "next/server";
import { isIntegrationProvider, isOAuthProvider, exchangeCodeForToken, INTEGRATIONS } from "@/lib/integrations";
import { getEnv } from "@/lib/env";
import { requireSession, resolveCategory } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const oauthError = req.nextUrl.searchParams.get("error");

  const decodedCategory = state ? Buffer.from(state, "base64url").toString("utf-8") : DEFAULT_CATEGORY;
  let category = decodedCategory;
  try {
    const session = await requireSession();
    category = resolveCategory(session, decodedCategory);
  } catch {
    const signInUrl = new URL("/signin", req.nextUrl.origin);
    return NextResponse.redirect(signInUrl);
  }

  const redirectTo = new URL(`/context-manager`, req.nextUrl.origin);
  redirectTo.searchParams.set("category", category);

  if (!isIntegrationProvider(provider) || !isOAuthProvider(provider)) {
    redirectTo.searchParams.set("integration_error", `Unknown provider "${provider}"`);
    return NextResponse.redirect(redirectTo);
  }

  if (oauthError || !code) {
    redirectTo.searchParams.set("integration_error", `${INTEGRATIONS[provider].name} authorization was cancelled or failed.`);
    return NextResponse.redirect(redirectTo);
  }

  try {
    const token = await exchangeCodeForToken(provider, code);
    if (!getEnv("SUPABASE_URL") || !getEnv("SUPABASE_SERVICE_ROLE_KEY")) {
      throw new Error("Supabase is not configured on the server, cannot save the connection.");
    }
    const { saveIntegration } = await import("@/lib/supabase");
    await saveIntegration(category, provider, token.access_token, token.refresh_token, token.account_label);
    redirectTo.searchParams.set("connected", provider);
  } catch (err) {
    redirectTo.searchParams.set(
      "integration_error",
      err instanceof Error ? err.message : `Failed to connect ${INTEGRATIONS[provider].name}.`
    );
  }

  return NextResponse.redirect(redirectTo);
}
