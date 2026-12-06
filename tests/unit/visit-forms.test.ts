import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { createManualBooking } from "@/server/services/bookings";
import { formFor, saveForm, readForm, formStates, formsOfPatient } from "@/server/services/visit-forms";
import { cleanAnswers, flagsOf } from "@/lib/visit-forms";
import { clinicDay } from "@/server/services/staff-views";

beforeEach(resetDb);

async function booked(hours = 72, followUp = false) {
  const owner = await staffActor("owner");
  const { user, patient } = await makePatient();
  const s = await makeSession("mohandessin", hours);
  const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed", isFollowUp: followUp } as never);
  await db.update(schema.bookings).set({ accountId: user.id, isFollowUp: followUp }).where(eq(schema.bookings.id, b.id));
  return { owner, user, patient, s, b };
}
const intake = { fullName: "Patient Test Name Four", age: "30", gender: "male", phone: "01000000001", mainReason: "لا أنام جيدًا", symptoms: ["sleep", "anxiety"] };

describe("visit forms", () => {
  it("first visit gets the history form, a follow-up the follow-up form, prefilled from the patient file", async () => {
    const a = await booked();
    const f = await formFor({ kind: "patient", userId: a.user.id }, a.b.id);
    expect(f.kind).toBe("intake");
    expect(f.answers.fullName).toBe(a.patient.fullName);
    const b = await booked(96, true);
    expect((await formFor({ kind: "patient", userId: b.user.id }, b.b.id)).kind).toBe("followup");
  });

  it("the patient saves a draft, then sends; required answers are checked and unknown answers dropped", async () => {
    const a = await booked();
    const me = { kind: "patient" as const, userId: a.user.id };
    expect((await saveForm(me, a.b.id, { fullName: "x" }, false)).status).toBe("draft");
    await expect(saveForm(me, a.b.id, { fullName: "x" }, true)).rejects.toThrow("form_incomplete");
    await saveForm(me, a.b.id, { ...intake, hacked: "<script>", gender: "robot" }, true).catch(() => null);
    const r = await saveForm(me, a.b.id, { ...intake, hacked: "<script>" }, true);
    expect(r.status).toBe("submitted");
    const [row] = await db.select().from(schema.visitForms).where(eq(schema.visitForms.bookingId, a.b.id));
    expect(row.answers).not.toHaveProperty("hacked");
    expect(row.answers.age).toBe(30);
    // someone else's booking is off limits
    const other = await makePatient();
    await expect(saveForm({ kind: "patient", userId: other.user.id }, a.b.id, intake, true)).rejects.toThrow("forbidden");
  });

  it("closes for the patient once the visit starts; staff with permission can still fill it", async () => {
    const a = await booked(-1);
    await expect(saveForm({ kind: "patient", userId: a.user.id }, a.b.id, intake, true)).rejects.toThrow("form_closed");
    const yara = await staffActor("booking_staff");
    await saveForm({ kind: "staff", id: yara.id, perms: yara.perms }, a.b.id, intake, true);
    const conf = await staffActor("confirmation_staff");
    await expect(saveForm({ kind: "staff", id: conf.id, perms: conf.perms }, a.b.id, intake, true)).rejects.toThrow("forbidden");
    // reading needs the doctor's permission
    await expect(readForm(yara, a.b.id)).rejects.toThrow("forbidden");
    expect((await readForm(a.owner, a.b.id))!.answers.mainReason).toBe("لا أنام جيدًا");
  });

  it("answers the doctor must notice are flagged and shown on the clinic-day screen", async () => {
    const a = await booked(-1);
    await saveForm({ kind: "staff", id: a.owner.id, perms: a.owner.perms }, a.b.id, { ...intake, symptoms: ["self_harm"] }, true);
    expect((await formStates([a.b.id])).get(a.b.id)).toEqual({ status: "submitted", flagged: true });
    const day = await clinicDay(a.s.date);
    const v = day.flatMap((p) => p.patients).find((x) => x.id === a.b.id)!;
    expect([v.form, v.flagged]).toEqual(["submitted", true]);
    expect(await formsOfPatient(a.patient.id)).toHaveLength(1);
    const { answers } = cleanAnswers("followup", { fullName: "x", progress: "worse", adherence: "yes" }, true);
    expect(flagsOf("followup", answers).map((f) => f.key)).toEqual(["progress:worse"]);
  });
});
