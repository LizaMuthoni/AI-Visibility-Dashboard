// Session resolution + cookie plumbing for the custom Supabase-Auth-backed
// login flow (see app/api/auth/login/route.ts). We don't use a browser
// Supabase client at all - the sign-in form posts credentials to our own
// route, which calls Supabase Auth server-side and sets httpOnly cookies
// itself, consistent with how the rest of this app reads config via
// lib/env.ts's getEnv() (works both locally and on Cloudflare Workers).
import { DEFAULT_CATEGORY } from "@/lib/defaultCategory";
import { cache } from "react";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { getSupabaseAuthClient } from "./supabaseAuth";
import { ALL_TRACKED_AGENTS } from "../agents";
import type { AuthRole, AuthSession } from "./types";
import { VIEW_AS_COOKIE, applyViewAs } from "./viewAs";

export const ACCESS_COOKIE = "sb_at";
export const REFRESH_COOKIE = "sb_rt";

const BASE_COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface SupabaseAuthUser {
  id: string;
  email?: string | null;
  app_metadata?: Record<string, unknown>;
}

export function sessionFromUser(user: SupabaseAuthUser | null | undefined): AuthSession | null {
  if (!user) return null;
  const meta = user.app_metadata ?? {};
  const role: AuthRole =
    meta.role === "admin" ? "admin" : meta.role === "team" ? "team" : meta.role === "viewer" ? "viewer" : "client";
  return {
    userId: user.id,
    email: user.email ?? "",
    role,
    category: role === "client" ? ((meta.category as string | undefined) ?? null) : null,
    clientId: role === "client" ? ((meta.client_id as string | undefined) ?? null) : null,
    allowedAgents: role === "client" ? ((meta.allowed_agents as string[] | undefined) ?? []) : null,
  };
}

/** Server Components, Server Actions, and Route Handlers. Returns null
 *  rather than throwing - use requireSession()/requireAdmin() to enforce.
 *  Memoized per request so the layout, the page and currentGroup() share one
 *  Supabase Auth round trip instead of making one each. */
export const getSession = cache(async (): Promise<AuthSession | null> => {
  const store = await cookies();
  const accessToken = store.get(ACCESS_COOKIE)?.value;
  if (!accessToken) return null;
  const { data, error } = await getSupabaseAuthClient().auth.getUser(accessToken);
  if (error || !data?.user) return null;
  return applyViewAs(sessionFromUser(data.user), store.get(VIEW_AS_COOKIE)?.value);
});

/** Same as getSession() but for middleware, which gets cookies from the
 *  NextRequest directly rather than next/headers. */
export async function getSessionFromRequest(req: NextRequest): Promise<AuthSession | null> {
  const accessToken = req.cookies.get(ACCESS_COOKIE)?.value;
  if (!accessToken) return null;
  const { data, error } = await getSupabaseAuthClient().auth.getUser(accessToken);
  if (error || !data?.user) return null;
  return applyViewAs(sessionFromUser(data.user), req.cookies.get(VIEW_AS_COOKIE)?.value);
}

export async function requireSession(): Promise<AuthSession> {
  const session = await getSession();
  if (!session) throw new AuthError(401, "Not signed in.");
  return session;
}

export async function requireAdmin(): Promise<AuthSession> {
  const session = await requireSession();
  if (session.role !== "admin") throw new AuthError(403, "Admin access required.");
  return session;
}

/** The single place that decides which category a request is allowed to
 *  see: admins/team get whatever they asked for (or the fallback), clients
 *  ALWAYS get their own assigned category regardless of what was
 *  requested - this is what actually stops a client from reading another
 *  brand's data by editing a URL or request body. */
export function resolveCategory(session: AuthSession, requested: string | null | undefined, fallback = DEFAULT_CATEGORY): string {
  if (session.role === "admin" || session.role === "team" || session.role === "viewer") return requested?.trim() || fallback;
  return session.category || fallback;
}

/** Which agent ids this session is allowed to see - every tracked coding
 *  agent and AI model for an admin/team member, or only the ones explicitly
 *  granted for a client (none until an admin grants some via /admin/clients). */
export function resolveAllowedAgents(session: AuthSession): string[] {
  if (session.role === "admin" || session.role === "team" || session.role === "viewer") return ALL_TRACKED_AGENTS.map((a) => a.id);
  return session.allowedAgents ?? [];
}

/** Convenience used by nearly every API route: requires a signed-in session
 *  and returns the category it's actually allowed to query, clamped for
 *  clients regardless of what the request asked for. Throws AuthError (use
 *  authErrorResponse() to convert it to a response) if not signed in. */
export async function requireCategory(requested: string | null | undefined, fallback = DEFAULT_CATEGORY): Promise<string> {
  const session = await requireSession();
  return resolveCategory(session, requested, fallback);
}

/** Converts a thrown AuthError into the { status, body } shape API routes
 *  return; returns null for anything else so callers can fall back to their
 *  own generic 500 handling. */
export function authErrorResponse(err: unknown): { status: number; body: { ok: false; error: string } } | null {
  if (err instanceof AuthError) {
    return { status: err.status, body: { ok: false, error: err.message } };
  }
  return null;
}

export function setSessionCookies(res: NextResponse, accessToken: string, refreshToken: string, expiresInSeconds: number) {
  res.cookies.set(ACCESS_COOKIE, accessToken, { ...BASE_COOKIE_OPTS, maxAge: expiresInSeconds });
  res.cookies.set(REFRESH_COOKIE, refreshToken, { ...BASE_COOKIE_OPTS, maxAge: 60 * 60 * 24 * 30 });
}

export function clearSessionCookies(res: NextResponse) {
  res.cookies.set(ACCESS_COOKIE, "", { ...BASE_COOKIE_OPTS, maxAge: 0 });
  res.cookies.set(REFRESH_COOKIE, "", { ...BASE_COOKIE_OPTS, maxAge: 0 });
}
