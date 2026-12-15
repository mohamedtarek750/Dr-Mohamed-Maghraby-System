import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { createManualBooking, markSeen, setNoShow, displayStatus } from "@/server/services/bookings";
import { clinicDay } from "@/server/services/staff-views";

beforeEach(resetDb);

const confirmed = async (owner: Awaited<ReturnType<typeof staffActor>>, sessionId: string) =>
  createManualBooking(owner, { sessionId, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
const get = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];

describe("clinic day: the doctor marks each patient when seen", () => {
  it("a seen patient leaves the waiting list and the day keeps the count", async () => {
    const doctor = await staffActor("owner");
    const s = await makeSession("mohandessin", -1); // running now
    const a = await confirmed(doctor, s.id), b = await confirmed(doctor, s.id), c = await confirmed(doctor, s.id);
    await markSeen(doctor, a.id, true);
    await markSeen(doctor, b.id, true);
    await markSeen(doctor, b.id, true); // a second tap changes nothing
    const [period] = (await clinicDay(s.date)).filter((p) => p.id === s.id);
    expect(period.patients.length).toBe(3);
    expect(period.patients.filter((p) => p.seenAt).map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
    expect(displayStatus(await get(a.id), s.startsAt)).toBe("completed");
    expect(displayStatus(await get(c.id), s.startsAt)).toBe("completed");
    // undo puts the patient back in the waiting list
    await markSeen(doctor, b.id, false);
    expect((await get(b.id)).seenAt).toBeNull();
  });

  it("seen and did-not-come exclude each other; future visits and other roles cannot be marked", async () => {
    const doctor = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    const s = await makeSession("mohandessin", -1);
    const a = await confirmed(doctor, s.id);
    await setNoShow(yara, a.id, true);
    await markSeen(doctor, a.id, true);
    expect([(await get(a.id)).noShowAt, !!(await get(a.id)).seenAt]).toEqual([null, true]);
    await setNoShow(yara, a.id, true);
    expect((await get(a.id)).seenAt).toBeNull();
    await expect(markSeen(yara, a.id, true)).rejects.toThrow("forbidden");
    const later = await makeSession("mohandessin", 72);
    const f = await confirmed(doctor, later.id);
    await expect(markSeen(doctor, f.id, true)).rejects.toThrow("not_started_yet");
  });

  it("emergencies show inside the period of their branch that day", async () => {
    const doctor = await staffActor("owner");
    const s = await makeSession("mohandessin", -1);
    await confirmed(doctor, s.id);
    const [holder] = await db.insert(schema.sessions).values({ branchId: s.branchId, date: s.date, startTime: "00:00-em", endTime: "23:59", startsAt: s.startsAt, endsAt: s.endsAt, capacityRegular: 0, capacityUrgent: 0, status: "emergency" }).returning();
    const e = await createManualBooking(doctor, { sessionId: holder.id, visitType: "emergency", patientId: (await makePatient()).patient.id, payment: { method: "cash", amount: 4000 }, saveAs: "confirmed", emergencyTime: s.startTime.slice(0, 5) });
    const day = await clinicDay(s.date);
    const period = day.find((p) => p.id === s.id)!;
    expect(period.patients[0].id).toBe(e.id); // emergencies first
    expect(day.some((p) => p.id === holder.id)).toBe(false);
  });
});
