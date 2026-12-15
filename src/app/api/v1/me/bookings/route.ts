import { z } from "zod";
import { clientIp, currentViewer } from "@/server/web/current";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { availableMethods } from "@/server/services/payments";
import { patientBookings } from "@/server/services/views";
import { createPatientHold, displayStatus } from "@/server/services/bookings";
import { fail } from "@/server/lib/errors";
import { json, guardWrite } from "../../_lib";

async function patient() {
  const v = await currentViewer();
  if (!v || v.user.kind !== "patient") fail("unauthorized", 401);
  return v!;
}

export async function GET() {
  return json(async () => {
    const v = await patient();
    const rows = await patientBookings(v.user.id);
    return rows.map(({ b, s, br, p }) => ({
      id: b.id, code: b.code, status: displayStatus(b, s.startsAt), visitType: b.visitType, price: b.price, amountPaid: b.amountPaid,
      date: s.date, startTime: s.startTime, endTime: s.endTime, branch: { id: br.id, nameAr: br.nameAr, nameEn: br.nameEn }, patient: { id: p.id, name: p.fullName },
      holdExpiresAt: b.status === "awaiting_transfer" && b.receiptAt ? null : b.holdExpiresAt, // under review: no deadline
    }));
  });
}

/** Create a seat hold (same service the web wizard uses). */
export async function POST(req: Request) {
  return json(async () => {
    guardWrite(req);
    const v = await patient();
    const d = z.object({
      sessionId: z.string().uuid(), visitType: z.enum(["regular", "urgent"]), patientId: z.string().uuid(), isFollowUp: z.boolean().default(false),
      holdKind: z.enum(["online", "transfer"]), consents: z.record(z.string(), z.string()),
    }).parse(await req.json());
    // same checks as the website: transfer only while transfers are accepted, and the same per-network limits
    const [s] = await db.select({ branchId: schema.sessions.branchId }).from(schema.sessions).where(eq(schema.sessions.id, d.sessionId));
    if (!s) fail("period_full", 409); // unknown periods answer exactly like a full one
    const [br] = await db.select({ isOnline: schema.branches.isOnline }).from(schema.branches).where(eq(schema.branches.id, s!.branchId));
    const methods = await availableMethods({ online: !!br?.isOnline, atCheckout: true });
    if (!methods.some((m) => (d.holdKind === "transfer" ? m.channel === "manual" : m.channel === "gateway"))) fail(d.holdKind === "transfer" ? "transfer_closed_now" : "invalid_method");
    const b = await createPatientHold({ ...d, accountId: v.user.id, ip: await clientIp() });
    return { id: b.id, code: b.code, status: b.status, holdExpiresAt: b.holdExpiresAt };
  });
}
