import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { createManualBooking, cancelByStaff, confirmPaidBooking, confirmTransfer, receiptReceived, recordRefundReturned, rejectRefund, extraHeld } from "@/server/services/bookings";
import { closeDate } from "@/server/services/admin";
import { csvCell } from "@/lib/csv";

beforeEach(resetDb);

const booking = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];
const refunds = async (id: string) => db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, id));

describe("money held for a booking", () => {
  it("a duplicate payment opens one refund; cancelling later refunds only the rest", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    // the same amount arrives a second time
    expect(await db.transaction((tx) => confirmPaidBooking(tx as never, b.id, b.price, null, null))).toBe("already_confirmed");
    expect((await refunds(b.id)).map((r) => r.amount)).toEqual([b.price]);
    expect(await extraHeld(db, await booking(b.id))).toBe(0); // the open refund already covers the extra
    // cancel: only the part not already waiting to go back gets a new refund
    await cancelByStaff(owner, b.id, "patient asked");
    const all = await refunds(b.id);
    expect(all.reduce((t, r) => t + r.amount, 0)).toBe(b.price * 2);
    // sending one leaves the booking waiting for the other
    await recordRefundReturned(owner, all[0].id, { amount: all[0].amount, method: "cash" });
    expect((await booking(b.id)).status).toBe("refund_pending");
    await recordRefundReturned(owner, all[1].id, { amount: all[1].amount, method: "cash" });
    expect((await booking(b.id)).status).toBe("refunded");
  });

  it("staff cancel with money handed back: never more than the clinic still holds", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await db.transaction((tx) => confirmPaidBooking(tx as never, b.id, b.price, null, null));
    const [dup] = await refunds(b.id);
    await recordRefundReturned(owner, dup.id, { amount: dup.amount, method: "cash" });
    await expect(cancelByStaff(owner, b.id, "x", false, { amount: b.price + 1, method: "cash" })).rejects.toThrow("invalid_amount");
    await cancelByStaff(owner, b.id, "x", false, { amount: b.price, method: "cash" });
    expect((await booking(b.id)).status).toBe("refunded");
  });

  it("rejecting the only refund of a cancelled booking ends it as cancelled", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await cancelByStaff(owner, b.id, "x");
    const [r] = await refunds(b.id);
    await rejectRefund(owner, r.id);
    expect((await booking(b.id)).status).toBe("cancelled");
  });

  it("a transfer sent for a day the clinic then closed stays in the queue and can be confirmed and refunded", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession("mohandessin", 72);
    const t = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: null, saveAs: "awaiting_transfer" });
    await receiptReceived(owner.id, t.id);
    // closing a day with bookings is now refused until they are resolved; a period cancelled meanwhile is simulated
    await expect(closeDate(owner, { branchId: s.branchId, date: s.date })).rejects.toThrow("affected_bookings");
    await db.update(schema.sessions).set({ status: "cancelled" }).where(eq(schema.sessions.id, s.id));
    expect((await booking(t.id)).holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 13 * 86_400_000); // under review: never runs out
    expect(await confirmTransfer(owner.id, t.id, { method: "instapay" })).toBe("confirmed");
    const alerts = await db.select().from(schema.staffAlerts).where(eq(schema.staffAlerts.bookingId, t.id));
    expect(alerts.some((a) => a.kind === "paid_closed_day")).toBe(true);
    await cancelByStaff(owner, t.id, "day closed", true);
    expect((await booking(t.id)).status).toBe("refund_pending");
  });
});

describe("finance export", () => {
  it("numbers stay numbers, formulas are disarmed", () => {
    expect(csvCell(-300)).toBe("-300");
    expect(csvCell("12.5")).toBe("12.5");
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("-1+1")).toBe("'-1+1");
  });
});

describe("accounts", () => {
  it("wrong passwords elsewhere never block a correct sign-in; a correct one clears the counters", async () => {
    const { signIn } = await import("@/server/auth/core");
    const { hashPassword } = await import("@/server/lib/crypto");
    const owner = await staffActor("owner");
    await db.update(schema.users).set({ passwordHash: await hashPassword("Right-pass-123!") }).where(eq(schema.users.id, owner.id));
    for (let i = 0; i < 5; i++) await expect(signIn({ email: owner.user.email, password: "x", ip: "9.9.9.9", staff: true })).rejects.toThrow("bad_credentials");
    await expect(signIn({ email: owner.user.email, password: "Right-pass-123!", ip: "9.9.9.9", staff: true })).rejects.toThrow("too_many_attempts");
    expect((await signIn({ email: owner.user.email, password: "Right-pass-123!", ip: "1.1.1.1", staff: true })).stage).toBeTruthy();
    const left = await db.select().from(schema.rateLimits);
    expect(left.some((r) => r.key.startsWith("signin-fail"))).toBe(false);
  });

  it("an owner invitation not yet accepted does not count as the last owner; changing its email replaces the link", async () => {
    const { inviteStaff, updateStaff } = await import("@/server/services/admin");
    const { acceptInvite } = await import("@/server/auth/core");
    const owner = await staffActor("owner");
    const [ownerRole] = await db.select().from(schema.roles).where(eq(schema.roles.isOwner, true));
    const inv = await inviteStaff(owner, { email: "new-owner@staff.local", name: "N", roleId: ownerRole.id });
    // the seeded owner may exist too: deactivate every other real owner first
    const others = (await db.select().from(schema.users).where(eq(schema.users.roleId, ownerRole.id))).filter((u) => u.id !== owner.id && u.id !== inv.user.id);
    for (const o of others) await db.update(schema.users).set({ active: false }).where(eq(schema.users.id, o.id));
    await expect(updateStaff(owner, owner.id, { active: false })).rejects.toThrow("last_owner");
    const before = (await db.select().from(schema.users).where(eq(schema.users.id, inv.user.id)))[0].inviteTokenHash;
    await updateStaff(owner, inv.user.id, { email: "fixed@staff.local" });
    expect((await db.select().from(schema.users).where(eq(schema.users.id, inv.user.id)))[0].inviteTokenHash).not.toBe(before);
    await db.update(schema.users).set({ passwordHash: "set" }).where(eq(schema.users.id, owner.id)); // a real, signed-in owner
    await updateStaff(owner, inv.user.id, { active: false });
    await expect(acceptInvite("whatever", "Strong-pass-123!")).rejects.toThrow("invite_invalid");
  });
});

describe("account deletion and files", () => {
  it("deleting an account waits for a paid visit ahead, then removes waitlist rows and email copies", async () => {
    const { anonymizeAccount } = await import("@/server/services/patients");
    const owner = await staffActor("owner");
    const { user, patient } = await makePatient();
    const s = await makeSession();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await db.update(schema.bookings).set({ accountId: user.id }).where(eq(schema.bookings.id, b.id));
    await db.insert(schema.waitlist).values({ sessionId: s.id, email: user.email, userId: user.id });
    await db.insert(schema.emailOutbox).values({ to: user.email, subject: "code", body: "123456", provider: "log", status: "logged" });
    await expect(anonymizeAccount(user.id, user.id)).rejects.toThrow("account_has_open_bookings");
    await cancelByStaff(owner, b.id, "x", false, { amount: b.price, method: "cash" });
    await anonymizeAccount(user.id, user.id);
    expect(await db.select().from(schema.waitlist)).toHaveLength(0);
    expect((await db.select().from(schema.emailOutbox)).every((m) => m.to !== user.email && !m.body.includes("123456"))).toBe(true);
  });

  it("removing a receipt document keeps the file its payment points to", async () => {
    const { deleteDocument, cleanupOrphanFiles } = await import("@/server/services/documents");
    const owner = await staffActor("owner");
    const { patient } = await makePatient();
    const [f] = await db.insert(schema.files).values({ storage: "db", data: Buffer.from("x"), mime: "image/jpeg", size: 1 }).returning();
    const s = await makeSession();
    const t = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: null, saveAs: "awaiting_transfer" });
    await confirmTransfer(owner.id, t.id, { method: "instapay", receiptFileId: f.id });
    const [d] = await db.insert(schema.documents).values({ patientId: patient.id, bookingId: t.id, fileId: f.id, docType: "receipt", uploadedBy: owner.id }).returning();
    await deleteDocument(owner.id, d.id);
    expect(await db.select().from(schema.files).where(eq(schema.files.id, f.id))).toHaveLength(1);
    // a file nobody uses, older than a day, is cleaned up
    const [o] = await db.insert(schema.files).values({ storage: "db", data: Buffer.from("y"), mime: "image/jpeg", size: 1, createdAt: new Date(Date.now() - 2 * 86_400_000) }).returning();
    expect(await cleanupOrphanFiles()).toBe(1);
    expect(await db.select().from(schema.files).where(eq(schema.files.id, o.id))).toHaveLength(0);
  });
});

describe("upkeep", () => {
  it("a salary raise counts from this month; earlier months keep the old salary", async () => {
    const { saveEmployee, profitForYear, amountIn } = await import("@/server/services/business");
    const { cairoDate } = await import("@/server/lib/time");
    const owner = await staffActor("owner");
    const now = cairoDate().slice(0, 7), year = Number(now.slice(0, 4));
    await saveEmployee(owner, null, { name: "Yara", title: "x", monthlySalary: 5000, startMonth: `${year}-01`, endMonth: null });
    const [e] = await db.select().from(schema.employees);
    await saveEmployee(owner, e.id, { name: "Yara", title: "x", monthlySalary: 7000, startMonth: `${year}-01`, endMonth: null });
    const rows = await profitForYear(year);
    expect(rows.find((r) => r.month === now)!.salaries).toBe(7000);
    if (now !== `${year}-01`) expect(rows.find((r) => r.month === `${year}-01`)!.salaries).toBe(5000);
    expect(amountIn("2020-01", 9, [])).toBe(9);
  });

  it("failed emails are tried again, and the team is told after the last try", async () => {
    const { retryFailedEmails } = await import("@/server/providers/email");
    await db.insert(schema.emailOutbox).values({ to: "x@test.local", subject: "تذكير", body: "hello", provider: "log", status: "failed", attempts: 1 });
    await retryFailedEmails(); // the log provider cannot repeat it: it is closed and reported
    const [m] = await db.select().from(schema.emailOutbox);
    expect(m.attempts).toBe(3);
    expect((await db.select().from(schema.staffAlerts)).some((a) => a.kind === "email_failed")).toBe(true);
  });
});
