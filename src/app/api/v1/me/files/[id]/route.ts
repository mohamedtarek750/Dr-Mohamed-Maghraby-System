import { NextResponse } from "next/server";
import { currentViewer } from "@/server/web/current";
import { ownDocumentFile } from "@/server/services/portal";

/** Opens one of the signed-in patient's own files. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await currentViewer();
  if (!v || v.user.kind !== "patient" || !/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const f = await ownDocumentFile(v.user.id, id);
  if (!f) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(f.bytes), {
    headers: {
      "Content-Type": f.mime, "Cache-Control": "private, no-store", "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'",
    },
  });
}
