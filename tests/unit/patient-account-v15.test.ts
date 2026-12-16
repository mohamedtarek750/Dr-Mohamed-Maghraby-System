import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor, CONSENTS } from "./helpers";
import { createPatientHold, createManualBooking, cancelByStaff } from "@/server/services/bookings";
import { startGatewayPayment, mockCheckoutOutcome } from "@/server/services/payments";
import { receiptOf, hasReceipt } from "@/server/services/receipts";
import { notifyBooking } from "@/server/services/notify";
import { portalData, notices, unseenNotices, markNoticesSeen } from "@/server/services/portal";

beforeEach(resetDb);

describe("payment receipt", () => {
  it("an online payment shows as paid through the gateway with its transaction number", async () => {
    const s = await makeSession("mohandessin", 72);
    const { user, patient } = await makePatient();
    const b = await createPatientHold({ accountId: user.id, patientId: patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    expect(await hasReceipt(b.id)).toBe(false);
    expect(await receiptOf(b.id)).toBeNull(); // an unpaid hold has nothing to receipt
    const { paymentId } = await startGatewayPayment(user.id, b.id, "paymob_card");
    await mockCheckoutOutcome(user.id, paymentId, "succeed");
    const r = (await receiptOf(b.id))!;
    expect(await hasReceipt(b.id)).toBe(true);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].online).toBe(true);
    expect(r.lines[0].method[0]).toContain("بطاقة");
    expect(r.lines[0].amount).toBe(b.price);
    expect(r.paid).toBe(b.price);
    expect(r.net).toBe(b.price);
    expect(r.test).toBe(true); // the test gateway: marked so nobody takes it for money
    expect(r.p.fileNo).toBe(patient.fileNo);
    // a real gateway payment carries the gateway's own number and no test mark
    await db.update(schema.payments).set({ provider: "paymob", providerTxnId: "998877" }).where(eq(schema.payments.id, paymentId));
    const real = (await receiptOf(b.id))!;
    expect(real.test).toBe(false);
    expect(real.lines[0].ref).toBe("998877");
  });

  it("cash and transfers recorded by staff carry their own reference; money sent back is taken off", async () => {
    const owner = await staffActor("owner");
    const { patient } = await makePatient();
    const s = await makeSession("mohandessin", 240);
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: { method: "instapay", reference: "IP-123456" }, saveAs: "confirmed" });
    const r = (await receiptOf(b.id))!;
    expect(r.lines[0].online).toBe(false);
    expect(r.lines[0].method).toEqual(["إنستاباي", "InstaPay"]);
    expect(r.lines[0].ref).toBe("IP-123456");
    expect(r.back).toBe(0);
    await cancelByStaff(owner, b.id, "the patient asked", true, { amount: r.paid, method: "cash" });
    const after = (await receiptOf(b.id))!;
    expect(after.back).toBe(r.paid);
    expect(after.net).toBe(0);
    expect(after.returned[0].method).toEqual(["نقدًا في العيادة", "Cash at the clinic"]);
  });

  it("a courtesy visit has no receipt", async () => {
    const owner = await staffActor("owner");
    const { patient } = await makePatient();
    const s = await makeSession("mohandessin", 72);
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: null, saveAs: "confirmed", complimentary: true });
    expect(await receiptOf(b.id)).toBeNull();
  });
});

describe("notifications kept in the account", () => {
  it("every booking message is saved for the account, without web addresses, and counts as new until opened", async () => {
    const owner = await staffActor("owner");
    const { user, patient } = await makePatient();
    const other = await makePatient();
    const s = await makeSession("mohandessin", 72);
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await db.delete(schema.patientNotices);
    await notifyBooking(b.id, "confirmed");
    await notifyBooking(b.id, "reminder");
    const list = await notices(user.id);
    expect(list.map((n) => n.kind)).toEqual(["reminder", "confirmed"]); // newest first
    expect(list[1].titleAr).toBe("تم تأكيد موعدك");
    expect(list[1].textAr).toContain(b.code);
    expect(list.map((n) => n.textAr + n.textEn).join(" ")).not.toMatch(/https?:\/\//);
    expect(list[0].bookingId).toBe(b.id);
    expect(await unseenNotices(user.id)).toBe(2);
    expect(await unseenNotices(other.user.id)).toBe(0); // another account sees nothing of it
    expect(await notices(other.user.id)).toHaveLength(0);
    await markNoticesSeen(user.id);
    expect(await unseenNotices(user.id)).toBe(0);
    expect(await notices(user.id)).toHaveLength(2); // opened, not deleted
    // the e-mail still goes out as before, with its links
    const mails = (await db.select().from(schema.emailOutbox)).filter((m) => m.to === user.email);
    expect(mails.length).toBeGreaterThanOrEqual(2);
    expect(mails.at(-1)!.body).toMatch(/account\/bookings\//);
  });
});

describe("patient card and progress", () => {
  it("only a person with a confirmed booking has a card; someone merely added to the account does not", async () => {
    const owner = await staffActor("owner");
    const { user, patient } = await makePatient();
    const [brother] = await db.insert(schema.patientProfiles).values({ accountId: user.id, fullName: "Brother Test Name", age: 25, phone: "01000000999" }).returning();
    expect((await portalData(user.id)).cardHolders).toHaveLength(0);
    // the account holder books for the brother only
    const s = await makeSession("mohandessin", 72);
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: brother.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await db.update(schema.bookings).set({ accountId: user.id }).where(eq(schema.bookings.id, b.id));
    const d = await portalData(user.id);
    expect(d.cardHolders.map((p) => p.id)).toEqual([brother.id]);
    expect(d.cardHolders[0].fileNo).not.toBe(patient.fileNo); // each person has a file of their own
    // an unpaid hold alone gives no card
    const held = await createPatientHold({ accountId: user.id, patientId: patient.id, sessionId: (await makeSession("mohandessin", 96)).id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    expect(held.status).toBe("pending_payment");
    expect((await portalData(user.id)).cardHolders.map((p) => p.id)).toEqual([brother.id]);
  });

  it("progress ratings come back per patient, oldest first, without missed or cancelled visits", async () => {
    const { user, patient } = await makePatient();
    const mk = async (hours: number, rating: number | null, extra: Partial<typeof schema.bookings.$inferInsert> = {}) => {
      const s = await makeSession("mohandessin", hours);
      const [b] = await db.insert(schema.bookings).values({ code: `PR-${hours}-${Math.random()}`, sessionId: s.id, visitType: "regular", patientId: patient.id, accountId: user.id, status: "confirmed", price: 2000, amountPaid: 2000, source: "staff", progressRating: rating, ...extra }).returning();
      return b;
    };
    await mk(-24 * 30, 3); await mk(-24 * 60, -1); await mk(-24 * 10, 7); await mk(-24 * 5, null);
    await mk(-24 * 3, 9, { noShowAt: new Date() }); await mk(-24 * 2, 8, { status: "cancelled" });
    const pts = (await portalData(user.id)).progressOf(patient.id);
    expect(pts.map((p) => p.rating)).toEqual([-1, 3, 7]);
  });
});
