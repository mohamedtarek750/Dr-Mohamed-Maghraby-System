import { NextResponse } from "next/server";
import { verifyFileToken } from "@/server/lib/crypto";
import { readFile } from "@/server/services/documents";
import { currentViewer } from "@/server/web/current";

/** Serves private files only with a valid short-lived signed token AND a signed-in user. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = new URL(req.url).searchParams.get("t") || "";
  if (!/^[0-9a-f-]{36}$/.test(id) || !verifyFileToken(id, t)) return new NextResponse("Not found", { status: 404 });
  const v = await currentViewer();
  if (!v) return new NextResponse("Not found", { status: 404 });
  const f = await readFile(id);
  if (!f) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(f.bytes), {
    headers: {
      "Content-Type": f.mime, "Cache-Control": "private, no-store", "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'",
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
}
