import { NextResponse } from "next/server";
import { currentViewer } from "@/server/web/current";
import { filesZip } from "@/server/services/portal";

/** All of the signed-in patient's files (every patient in the account) in one zip. */
export async function GET() {
  const v = await currentViewer();
  if (!v || v.user.kind !== "patient") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const zip = await filesZip(v.user.id);
  return new NextResponse(new Uint8Array(zip), { headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="my-files.zip"', "Cache-Control": "private, no-store" } });
}
