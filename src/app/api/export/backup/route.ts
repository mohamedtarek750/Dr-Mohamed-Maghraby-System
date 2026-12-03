import { NextResponse } from "next/server";
import { currentViewer } from "@/server/web/current";
import { backupZip } from "@/server/services/digest";
import { audit } from "@/server/lib/audit";
import { cairoDate } from "@/server/lib/time";

/** Owner-only full backup download (bookings + patients). */
export async function GET() {
  const v = await currentViewer();
  if (!v || v.user.kind !== "staff" || !v.perms.has("reports.profit") || !v.perms.has("patients.view_contact")) return new NextResponse("Forbidden", { status: 403 });
  const date = cairoDate();
  const z = await backupZip(date);
  await audit(v.user.id, "backup.downloaded", "system", null, { bookings: z.bookings, patients: z.patients });
  return new NextResponse(new Uint8Array(z.zip), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="backup-${date}.zip"`, "Cache-Control": "no-store" } });
}
