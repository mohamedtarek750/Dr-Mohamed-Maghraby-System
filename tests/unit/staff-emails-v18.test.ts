import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { createManualBooking } from "@/server/services/bookings";
import { sendMorningDigest } from "@/server/services/digest";
import { notifyStaff } from "@/server/services/notify";
import { notifyStaffScheduleMove } from "@/server/services/admin";
import { addDays, cairoDate, fmtDate } from "@/server/lib/time";

beforeEach(resetDb);

const outbox = () => db.select().from(schema.emailOutbox);

describe("morning summary and days off", () => {
  it("is not sent on a day with no periods, no patients and nothing recorded the day before", async () => {
    await staffActor("owner");
    expect(await sendMorningDigest(addDays(cairoDate(), 40))).toBe(0);
    expect(await outbox()).toHaveLength(0);
  });

  it("still goes on a working day that has no patients yet", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession();
    expect(await sendMorningDigest(s.date)).toBe(1);
    const [mail] = await outbox();
    expect(mail).toMatchObject({ to: owner.user.email, subject: "ملخص اليوم: 0 مريض" });
    expect(mail.body).not.toContain("لا توجد فترات عمل اليوم");
  });

  it("on a day off after a courtesy visit was recorded, reports that and says so in the subject", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    const p = await makePatient();
    await createManualBooking(yara, { sessionId: (await makeSession()).id, visitType: "regular", patientId: p.patient.id, payment: null, saveAs: "confirmed", complimentary: true, notes: "مجاملة: قريب الدكتور" });
    expect(await sendMorningDigest(addDays(cairoDate(), 1))).toBe(1);
    const [mail] = (await outbox()).filter((m) => m.to === owner.user.email);
    expect(mail.subject).toBe("لا فترات عمل اليوم — ما سُجّل أمس");
    expect(mail.body).toContain("لا توجد فترات عمل اليوم.");
    expect(mail.body).toContain("مجاملات سُجّلت أمس");
  });
});

describe("alerts to the booking staff say what happened", () => {
  it("the rest of a confirmed booking's price is not announced as a new booking", async () => {
    const yara = await staffActor("booking_staff");
    const p = await makePatient();
    const b = await createManualBooking(yara, { sessionId: (await makeSession()).id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await db.delete(schema.emailOutbox);
    await notifyStaff(b.id, "balance_paid");
    const [mail] = (await outbox()).filter((m) => m.to === yara.user.email);
    expect(mail.subject).toBe(`وصل باقي مبلغ الحجز — ${b.code}`);
    expect(mail.body).not.toContain("حجز جديد");
    expect(mail.body).not.toContain("قائمة انتظار التحويل");
  });

  it("an uploaded receipt is not described as a booking nobody paid for", async () => {
    const yara = await staffActor("booking_staff");
    const p = await makePatient();
    const b = await createManualBooking(yara, { sessionId: (await makeSession()).id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await db.update(schema.bookings).set({ amountPaid: 0 }).where(eq(schema.bookings.id, b.id));
    await db.delete(schema.emailOutbox);
    await notifyStaff(b.id, "receipt_uploaded");
    const [mail] = (await outbox()).filter((m) => m.to === yara.user.email);
    expect(mail.body).toContain("رفع المريض إيصال التحويل");
    expect(mail.body).not.toContain("لم يُدفع بعد");
  });

  it("patients moved by a schedule change are listed with a readable date", async () => {
    const yara = await staffActor("booking_staff");
    const p = await makePatient();
    const s = await makeSession();
    const b = await createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await db.delete(schema.emailOutbox);
    await notifyStaffScheduleMove([b.id], "5:00 م", "7:00 م");
    const [mail] = (await outbox()).filter((m) => m.to === yara.user.email);
    expect(mail.body).toContain(fmtDate(s.date, "ar"));
    expect(mail.body).not.toContain(`- ${s.date} ·`);
  });
});
