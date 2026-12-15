import { NextResponse } from "next/server";
import { isServiceError } from "@/server/lib/errors";
import { RateLimitError } from "@/server/lib/audit";
import { ServiceError } from "@/server/lib/errors";

/** Requests that change something: JSON only and from this site (a cross-site form can send neither). */
export function guardWrite(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) throw new ServiceError("invalid_input", 415);
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (origin && host && new URL(origin).host !== host) throw new ServiceError("forbidden", 403);
}

/** Shared JSON wrapper for the versioned REST API used by future native apps. */
export async function json<T>(fn: () => Promise<T>) {
  try {
    return NextResponse.json({ ok: true, data: await fn() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (isServiceError(e)) return NextResponse.json({ ok: false, error: e.code }, { status: e.status });
    if (e instanceof RateLimitError) return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
    if (e && typeof e === "object" && "issues" in e) return NextResponse.json({ ok: false, error: "invalid_input" }, { status: 400 });
    console.error("api error", (e as Error)?.message);
    return NextResponse.json({ ok: false, error: "generic" }, { status: 500 });
  }
}
