import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor, CONSENTS } from "./helpers";
import { cairoToUtc, expiryWithinHours } from "@/server/lib/time";
import { openTotpSecret, sealTotpSecret } from "@/server/lib/crypto";
import { setSetting, DEFAULTS } from "@/server/services/settings";
import { createPatientHold, receiptReceived, rejectTransfer, sweepExpiredHolds, transferStrikes } from "@/server/services/bookings";
import { processGatewayResult } from "@/server/services/payments";
import { mergeProfiles } from "@/server/services/patients";
import { saveMethod } from "@/server/services/admin";

const booking = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];

describe("contact hours that run past midnight", () => {
  it("counts the minutes after midnight as the same day's window", () => {
    // 13:00 to 01:00: 120 minutes from 23:30 run to 01:00 (90 minutes), then 30 minutes from 13:00 next day
    const start = cairoToUtc("2026-12-01", "23:30");
    expect(expiryWithinHours(start, 120, "13:00", "01:00").getTime()).toBe(cairoToUtc("2026-12-02", "13:30").getTime());
    // 00:30 is still inside the window that opened the day before
    expect(expiryWithinHours(cairoToUtc("2026-12-02", "00:30"), 20, "13:00", "01:00").getTime()).toBe(cairoToUtc("2026-12-02", "00:50").getTime());
    // the usual same-day hours are unchanged
    expect(expiryWithinHours(cairoToUtc("2026-12-01", "10:00"), 120, "13:00", "23:00").getTime()).toBe(cairoToUtc("2026-12-01", "15:00").getTime());
  });
});

describe("authenticator secret", () => {
  it("is stored encrypted and read back; older plain values still work", () => {
    const sealed = sealTotpSecret("JBSWY3DPEHPK3PXP");
    expect(sealed.startsWith("enc:v1:")).toBe(true);
    expect(sealed).not.toContain("JBSWY3DPEHPK3PXP");
    expect(openTotpSecret(sealed)).toBe("JBSWY3DPEHPK3PXP");
    expect(openTotpSecret("JBSWY3DPEHPK3PXP")).toBe("JBSWY3DPEHPK3PXP");
  });
});

describe("Paymob callbacks", () => {
  beforeEach(resetDb);
  it("a callback for a Paymob payment with no order number on record is refused", async () => {
    const p = await makePatient();
    const b = await createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: (await makeSession()).id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    const [pay] = await db.insert(schema.payments).values({ bookingId: b.id, purpose: "booking", provider: "paymob", channel: "gateway", method: "card", amount: b.price, currency: "EGP", status: "pending", providerRef: "12345" }).returning();
    expect(await processGatewayResult({ paymentId: pay.id, txnId: "t1", amountCents: b.price * 100, currency: "EGP", success: true, pending: false, orderId: "999", raw: {} }, "paymob")).toBe("rejected_unknown");
    expect((await booking(b.id)).status).toBe("pending_payment");
  });
});

describe("patient records", () => {
  beforeEach(resetDb);
  it("records of two different accounts are never merged", async () => {
    const owner = await staffActor("owner");
    const a = await makePatient(), b = await makePatient();
    await expect(mergeProfiles(owner, a.patient.id, b.patient.id)).rejects.toThrow("merge_different_accounts");
    // a staff-made record with no account can still be merged in
    const [walkIn] = await db.insert(schema.patientProfiles).values({ fullName: "Walk in", phone: a.patient.phone }).returning();
    await mergeProfiles(owner, a.patient.id, walkIn.id);
    expect(await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.id, walkIn.id))).toHaveLength(0);
  });
});

describe("payment method edits", () => {
  beforeEach(resetDb);
  it("only switch it on or off and change its instructions", async () => {
    const owner = await staffActor("owner");
    const [m] = await db.select().from(schema.paymentMethods).limit(1);
    await saveMethod(owner, m.key, { enabled: !m.enabled, instructionsAr: "تعليمات", instructionsEn: "Steps", channel: "gateway", integrationEnv: "X" } as never);
    const [after] = await db.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.key, m.key));
    expect(after).toMatchObject({ enabled: !m.enabled, instructionsAr: "تعليمات", instructionsEn: "Steps", channel: m.channel, integrationEnv: m.integrationEnv });
  });
});

describe("manual transfer receipts under review", () => {
  beforeEach(async () => {
    await resetDb();
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "23:59" });
  });
  const hold = async (p: Awaited<ReturnType<typeof makePatient>>, hours = 72) =>
    createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: (await makeSession("mohandessin", hours)).id, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS });

  it("a receipt left unreviewed for a day releases its place and tells the Owner", async () => {
    const p = await makePatient();
    const b = await hold(p);
    await receiptReceived(p.user.id, b.id, "IP-998877");
    await sweepExpiredHolds();
    expect((await booking(b.id)).status).toBe("awaiting_transfer"); // still kept within the day
    await db.execute(sql`update bookings set receipt_at = now() - interval '25 hours' where id = ${b.id}`);
    await sweepExpiredHolds();
    expect((await booking(b.id)).status).toBe("expired");
    expect((await db.select().from(schema.staffAlerts).where(eq(schema.staffAlerts.bookingId, b.id))).map((a) => a.kind)).toContain("review_released");
    // it is not a missed receipt window: the receipt came in time
    expect(await transferStrikes(db, p.user.id)).toBe(0);
  });

  it("a transfer the team rejected counts against the account like a missed window", async () => {
    const owner = await staffActor("owner");
    const p = await makePatient();
    const b = await hold(p);
    await receiptReceived(p.user.id, b.id, "IP-112233");
    await rejectTransfer(owner.id, b.id, "no money arrived");
    expect(await transferStrikes(db, p.user.id)).toBe(1);
  });
});
