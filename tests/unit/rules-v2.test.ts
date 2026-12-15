import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor, CONSENTS, branch } from "./helpers";
import { createPatientHold, createManualBooking, onlineTier, insideWindow, confirmPaidBooking } from "@/server/services/bookings";
import { effectiveCapacity, takenSeats } from "@/server/services/schedule";
import { profitForYear, followUpLists, patientsByCountry, saveEmployee, saveRecurring, saveExpense } from "@/server/services/business";
import { setSetting, DEFAULTS } from "@/server/services/settings";
import { storeUpload, addDocument } from "@/server/services/documents";
import { cairoToUtc, cairoDate } from "@/server/lib/time";

beforeEach(async () => { await resetDb(); });

// card payments take the place only once paid, so each hold here is paid straight away
const hold = async (u: { user: { id: string }; patient: { id: string } }, sessionId: string, visitType: "regular" | "urgent", extra = {}) => {
  const b = await createPatientHold({ accountId: u.user.id, patientId: u.patient.id, sessionId, visitType, holdKind: "online", isFollowUp: false, consents: CONSENTS, ...extra });
  await db.transaction((tx) => confirmPaidBooking(tx as never, b.id, b.price, null, null));
  return b;
};

describe("urgent places", () => {
  it("patients can book urgent only once regular places are full", async () => {
    const s = await makeSession("mohandessin", 100, [1, 1]);
    const a = await makePatient();
    await expect(hold(a, s.id, "urgent")).rejects.toThrow("urgent_only_when_full");
    await hold(a, s.id, "regular");
    const b = await makePatient();
    const u = await hold(b, s.id, "urgent");
    expect(u.visitType).toBe("urgent");
  });

  it("48 hours before the period unsold urgent places become regular; with all 15 taken it is full", async () => {
    const s = await makeSession("mohandessin", 30, [1, 1]); // inside the 48h window
    const cap = effectiveCapacity(s, 0, 48);
    expect(cap).toMatchObject({ regular: 2, urgent: 0, released: true });
    const a = await makePatient(); await hold(a, s.id, "regular");
    const b = await makePatient(); await hold(b, s.id, "regular"); // takes the released urgent place
    const c = await makePatient();
    await expect(hold(c, s.id, "regular")).rejects.toThrow("period_full");
    expect(await takenSeats(db as never, s.id, "regular")).toBe(2);
    expect(effectiveCapacity({ ...s, startsAt: new Date(Date.now() + 100 * 3600_000) }, 0, 48)).toMatchObject({ regular: 1, urgent: 1 });
  });
});

describe("online consultations", () => {
  it("price follows residence and nationality; only patients living outside Egypt upload a passport", async () => {
    expect(onlineTier("EG", "SA")).toBe("egypt");
    expect(onlineTier("AE", "EG")).toBe("egyptianAbroad");
    expect(onlineTier("DE", "DE")).toBe("foreignAbroad");
    await setSetting("onlineSeats", { ...DEFAULTS.onlineSeats, places: [...Array.from({ length: 13 }, () => ({ accepts: ["egypt" as const], releaseHours: 0, releaseTo: [] })), ...Array.from({ length: 2 }, () => ({ accepts: ["urgent" as const], releaseHours: 0, releaseTo: [] }))] });
    const s = await makeSession("online", 240, [13, 2]);
    const p = await makePatient();
    await expect(hold(p, s.id, "regular", { residenceCountry: "DE", nationality: "DE" })).rejects.toThrow("passport_required"); // living outside Egypt needs a passport
    const sharp = (await import("sharp")).default;
    const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#ffffff" } }).png().toBuffer();
    const fileId = await storeUpload(png, p.user.id);
    const doc = await addDocument({ patientId: p.patient.id, fileId, docType: "passport", uploadedBy: p.user.id });
    const b = await hold(p, s.id, "urgent", { residenceCountry: "AE", nationality: "EG", passportDocId: doc.id });
    expect(b.price).toBe(5000);
    expect(b.residenceCountry).toBe("AE");
    const q = await makePatient();
    const doc2 = await addDocument({ patientId: q.patient.id, fileId, docType: "passport", uploadedBy: q.user.id });
    expect((await hold(q, s.id, "urgent", { residenceCountry: "DE", nationality: "DE", passportDocId: doc2.id })).price).toBe(10000);
    const eg = await makePatient(); // living in Egypt (any nationality) books without a passport
    expect((await hold(eg, s.id, "regular", { residenceCountry: "EG", nationality: "SA" })).price).toBe(3000);
    const ab = await makePatient(); // an Egyptian living abroad still needs one
    await expect(hold(ab, s.id, "regular", { residenceCountry: "SA", nationality: "EG" })).rejects.toThrow("passport_required");
    // patients abroad have no group of their own here, so they took the urgent places at their own price; Egypt residents get the regular place
    const { onlineQuote } = await import("@/server/services/bookings");
    expect(await onlineQuote(s.id, "EG", "EG")).toMatchObject({ available: true, visitType: "regular", urgentOnly: false, price: 3000 });
    const byCountry = await patientsByCountry();
    void byCountry;
  });
});

describe("transfers", () => {
  it("are accepted only inside the staff shift", async () => {
    expect(insideWindow(cairoToUtc("2026-12-01", "13:00"), "12:00", "23:59")).toBe(true);
    expect(insideWindow(cairoToUtc("2026-12-01", "09:00"), "12:00", "23:59")).toBe(false);
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "00:01" });
    const s = await makeSession("mohandessin", 100);
    const p = await makePatient();
    const now = new Date();
    const inside = insideWindow(now, "00:00", "00:01");
    const attempt = createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: s.id, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS });
    if (inside) await attempt; else await expect(attempt).rejects.toThrow("transfer_closed_now");
  });
});

describe("money and follow-up", () => {
  it("monthly profit = payments − refunds − salaries − rent/installments − other; booking staff can add but profit needs its own permission", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    expect(yara.perms.has("expenses.manage")).toBe(true);
    expect(yara.perms.has("reports.profit")).toBe(false);
    const month = cairoDate().slice(0, 7);
    await saveEmployee(yara, null, { name: "Nurse", title: "", monthlySalary: 4000, startMonth: month, endMonth: null });
    await saveRecurring(yara, null, { name: "Rent", category: "rent", monthlyAmount: 10000, startMonth: month, endMonth: null });
    await saveExpense(yara, null, { date: cairoDate(), category: "bills", amount: 500, note: null });
    const s = await makeSession();
    const { patient } = await makePatient();
    await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    const months = await profitForYear(Number(month.slice(0, 4)));
    const m = months.find((x) => x.month === month)!;
    expect(m).toMatchObject({ revenue: 2000, salaries: 4000, fixed: 10000, other: 500, profit: 2000 - 14500 });
    const jana = await staffActor("confirmation_staff");
    await expect(saveExpense(jana, null, { date: cairoDate(), category: "bills", amount: 1, note: null })).rejects.toThrow("forbidden");
  });

  it("lists patients who came once and those not seen for 3 months", async () => {
    const owner = await staffActor("owner");
    const { patient } = await makePatient();
    const [br] = [await branch("mohandessin")];
    const old = new Date(Date.now() - 100 * 86400_000);
    const [s] = await db.insert(schema.sessions).values({ branchId: br.id, date: old.toISOString().slice(0, 10), startTime: "13:00", endTime: "15:00", startsAt: old, endsAt: new Date(old.getTime() + 7200_000), capacityRegular: 13, capacityUrgent: 2 }).returning();
    await db.insert(schema.bookings).values({ code: "MM-OLD1-0001", sessionId: s.id, visitType: "regular", patientId: patient.id, status: "confirmed", price: 2000, amountPaid: 2000, source: "staff", createdBy: owner.id });
    const l = await followUpLists();
    expect(l.once.some((x) => x.id === patient.id)).toBe(true);
    expect(l.lapsed.some((x) => x.id === patient.id)).toBe(true);
    void eq;
  });
});
