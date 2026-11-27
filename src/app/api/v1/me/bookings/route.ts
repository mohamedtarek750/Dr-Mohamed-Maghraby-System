import { z } from "zod";
import { currentViewer } from "@/server/web/current";
import { patientBookings } from "@/server/services/views";
import { createPatientHold, displayStatus } from "@/server/services/bookings";
import { fail } from "@/server/lib/errors";
import { json } from "../../_lib";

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
      holdExpiresAt: b.holdExpiresAt,
    }));
  });
}

/** Create a seat hold (same service the web wizard uses). */
export async function POST(req: Request) {
  return json(async () => {
    const v = await patient();
    const d = z.object({
      sessionId: z.string().uuid(), visitType: z.enum(["regular", "urgent"]), patientId: z.string().uuid(), isFollowUp: z.boolean().default(false),
      holdKind: z.enum(["online", "transfer"]), consents: z.record(z.string(), z.string()),
    }).parse(await req.json());
    const b = await createPatientHold({ ...d, accountId: v.user.id });
    return { id: b.id, code: b.code, status: b.status, holdExpiresAt: b.holdExpiresAt };
  });
}
