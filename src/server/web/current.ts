import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { permissionsOf, resolveSession, type User } from "../auth/core";
import type { Permission } from "../lib/permissions";
import { isServiceError, ServiceError } from "../lib/errors";
import { RateLimitError } from "../lib/audit";
import { env } from "../lib/env";

export const SESSION_COOKIE = "mm_session";

export const currentSession = cache(async () => {
  const jar = await cookies();
  return resolveSession(jar.get(SESSION_COOKIE)?.value);
});

export type Viewer = { user: User; sessionId: string; perms: Set<Permission>; startedAt?: Date };

export const currentViewer = cache(async (): Promise<Viewer | null> => {
  const s = await currentSession();
  if (!s || s.stage !== "full") return null;
  return { user: s.user, sessionId: s.sessionId, perms: await permissionsOf(s.user), startedAt: s.startedAt };
});

const prefix = (locale: string) => (locale === "en" ? "/en" : "");

export async function requirePatient(locale: string, next?: string): Promise<Viewer> {
  const v = await currentViewer();
  if (!v || v.user.kind !== "patient") redirect(`${prefix(locale)}/account/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  return v!;
}

/** Staff gate: signed in, password changed, 2FA set up when required, and (optionally) a permission. */
export async function requireStaff(locale: string, perm?: Permission | Permission[], opts: { allowSetup?: boolean } = {}): Promise<Viewer> {
  const v = await currentViewer();
  const p = prefix(locale);
  if (!v || v.user.kind !== "staff") redirect(`${p}/dashboard/login`);
  if (!opts.allowSetup) {
    if (env.staff2fa() && !v!.user.totpEnabled) redirect(`${p}/dashboard/setup/2fa`);
    if (v!.user.mustChangePassword) redirect(`${p}/dashboard/setup/password`);
  }
  if (perm) {
    const list = Array.isArray(perm) ? perm : [perm];
    if (!list.some((x) => v!.perms.has(x))) redirect(`${p}/dashboard?denied=1`);
  }
  return v!;
}

export async function setSessionCookie(token: string, kind: string) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/",
    maxAge: kind === "staff" ? 60 * 60 * 12 : 60 * 60 * 24 * 30,
  });
}
export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function clientIp() {
  const h = await headers();
  // Vercel sets these itself; the first x-forwarded-for entry can be written by the visitor
  return (h.get("x-vercel-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || (h.get("x-forwarded-for") || "").split(",").pop()!.trim() || "local";
}
export async function userAgent() {
  return (await headers()).get("user-agent") || undefined;
}

export type ActionResult<T = unknown> = { ok: true; data?: T; message?: string } | { ok: false; error: string; details?: Record<string, unknown> };

/** Wrap a server action body: converts ServiceErrors into codes. Never leaks internals. */
export async function act<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
    if (isServiceError(e)) return { ok: false, error: e.code, details: e.details };
    if (e instanceof RateLimitError) return { ok: false, error: "rate_limited" };
    if (e && typeof e === "object" && "issues" in e) return { ok: false, error: "invalid_input" };
    console.error("action error", (e as Error)?.message);
    return { ok: false, error: "generic" };
  }
}

/** Server-side CSRF defence for route handlers: same-origin check. (Server actions already verify Origin.) */
export async function assertSameOrigin() {
  const h = await headers();
  const origin = h.get("origin");
  const host = h.get("x-forwarded-host") || h.get("host");
  if (origin && host && new URL(origin).host !== host) throw new Error("csrf");
}

/** Sensitive account changes (two-step sign-in) need a recent sign-in, so an unattended open session cannot be taken over. */
export function requireFreshSignIn(v: Viewer, minutes = 30) {
  if (!v.startedAt || Date.now() - v.startedAt.getTime() > minutes * 60_000) throw new ServiceError("reauth_required", 401);
}
