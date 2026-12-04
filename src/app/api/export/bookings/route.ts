import { NextResponse } from "next/server";
import { currentViewer } from "@/server/web/current";
import { listBookings } from "@/server/services/staff-views";
import { displayStatus } from "@/server/services/bookings";
import { audit } from "@/server/lib/audit";
import { csvCell } from "@/lib/csv";


export async function GET(req: Request) {
  const v = await currentViewer();
  if (!v || v.user.kind !== "staff" || !v.perms.has("bookings.export")) return new NextResponse("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const ok = (k: string, re: RegExp) => (sp.get(k) && re.test(sp.get(k)!) ? sp.get(k)! : undefined);
  const rows = await listBookings({ branchId: ok("branch", /^[0-9a-f-]{36}$/), from: ok("from", /^\d{4}-\d{2}-\d{2}$/), to: ok("to", /^\d{4}-\d{2}-\d{2}$/), status: ok("status", /^[a-z_]+$/), visitType: ok("vt", /^(regular|urgent|emergency)$/), source: ok("source", /^(online|staff)$/), method: ok("method", /^[a-z_]+$/), callStatus: ok("call", /^[a-z_]+$/), q: sp.get("q")?.slice(0, 80), sessionId: ok("session", /^[0-9a-f-]{36}$/) }, 5000);
  const contact = v.perms.has("patients.view_contact");
  const head = ["code", "date", "start", "branch", "status", "source", "patient", ...(contact ? ["phone"] : []), "call_status"];
  const lines = [head.join(",")];
  for (const { b, s, br, p } of rows) {
    lines.push([b.code, s.date, s.startTime, br.nameEn, displayStatus(b, s.startsAt), b.source, p.fullName, ...(contact ? [p.phone] : []), b.callStatus].map(csvCell).join(","));
  }
  await audit(v.user.id, "bookings.exported", "booking", null, { count: rows.length });
  return new NextResponse("﻿" + lines.join("\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="bookings${rows[0] && sp.get("session") ? `-${rows[0].s.date}-${rows[0].s.startTime.slice(0, 5).replace(":", "")}` : ""}.csv"`, "Cache-Control": "no-store" } });
}
