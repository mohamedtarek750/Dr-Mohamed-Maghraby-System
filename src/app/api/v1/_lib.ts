import { NextResponse } from "next/server";
import { isServiceError } from "@/server/lib/errors";
import { RateLimitError } from "@/server/lib/audit";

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
