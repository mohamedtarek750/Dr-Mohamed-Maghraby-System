import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { createManualBooking, followUpIds } from "@/server/services/bookings";
import { resetStaffPassword, setBranchActive, setUserOverride } from "@/server/services/admin";
import { permissionsOf } from "@/server/auth/core";
import { saveProgress, saveQuestions, portalData } from "@/server/services/portal";
import { sendMonthlyReport } from "@/server/services/digest";
import { ageFrom } from "@/lib/age";

beforeEach(resetDb);

const confirmed = async (owner: Awaited<ReturnType<typeof staffActor>>, sessionId: string, patientId: string, accountId?: string) => {
  const b = await createManualBooking(owner, { sessionId, visitType: "regular", patientId, payment: { method: "cash" }, saveAs: "confirmed", allowSameDay: true });
  if (accountId) await db.update(schema.bookings).set({ accountId }).where(eq(schema.bookings.id, b.id));
  return b;
};

describe("follow-up worked out when read", () => {
  it("a visit after an earlier confirmed visit is a follow-up, even when booked before the first one happened", async () => {
    const owner = await staffActor("owner");
    const p = await makePatient();
    const first = await confirmed(owner, (await makeSession("mohandessin", 30)).id, p.patient.id);
    const second = await confirmed(owner, (await makeSession("mohandessin", 200)).id, p.patient.id);
    const f = await followUpIds([first.id, second.id]);
    expect([f.has(first.id), f.has(second.id)]).toEqual([false, true]);
    // a missed first visit does not make the next one a follow-up
    await db.update(schema.bookings).set({ noShowAt: new Date() }).where(eq(schema.bookings.id, first.id));
    expect((await followUpIds([second.id])).has(second.id)).toBe(false);
  });
});

describe("patient space", () => {
  it("progress is rated only on a follow-up near or after it; questions only on one's own upcoming visit", async () => {
    const owner = await staffActor("owner");
    const p = await makePatient();
    const first = await confirmed(owner, (await makeSession("mohandessin", 30)).id, p.patient.id, p.user.id);
    const second = await confirmed(owner, (await makeSession("mohandessin", 100)).id, p.patient.id, p.user.id);
    await expect(saveProgress(p.user.id, first.id, 7, null)).rejects.toThrow("not_allowed");
    await saveProgress(p.user.id, second.id, 7, "sleeping better");
    await saveProgress(p.user.id, second.id, -1, null); // "worse" is allowed too
    const [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, second.id));
    expect(b.progressRating).toBe(-1);
    await saveQuestions(p.user.id, second.id, "Same dose?");
    const other = await makePatient();
    await expect(saveQuestions(other.user.id, second.id, "x")).rejects.toThrow("not_found");
    const d = await portalData(p.user.id);
    expect(d.next?.b.id).toBe(first.id);
    expect(d.visits.length).toBe(0); // nothing has happened yet
  });

  it("age comes from the date of birth", () => {
    const on = new Date("2026-12-15T10:00:00Z");
    expect(ageFrom("2000-12-15", on)).toBe(26);
    expect(ageFrom("2000-12-16", on)).toBe(25);
    expect(ageFrom("bad", on)).toBeNull();
  });
});

describe("owner decisions and staff safety", () => {
  it("only the Owner closes a branch, and never while it still has upcoming bookings", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    const s = await makeSession("mohandessin", 100);
    await expect(setBranchActive(yara, s.branchId, false)).rejects.toThrow("owner_only");
    await confirmed(owner, s.id, (await makePatient()).patient.id);
    await expect(setBranchActive(owner, s.branchId, false)).rejects.toThrow("branch_has_bookings");
    const other = await makeSession("fifth-settlement", 100);
    await setBranchActive(owner, other.branchId, false);
    await setBranchActive(owner, other.branchId, true);
  });

  it("a password reset never reaches the Owner or the person doing it", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    await setUserOverride(owner, yara.id, "users.manage", "grant");
    const y = { ...yara, perms: await permissionsOf(yara.user) };
    await expect(resetStaffPassword(y, owner.id)).rejects.toThrow();
    await expect(resetStaffPassword(y, yara.id)).rejects.toThrow();
  });
});

describe("monthly report", () => {
  it("goes to the doctor once, on the first of the month", async () => {
    await staffActor("owner");
    expect(await sendMonthlyReport("2026-12-09")).toBe(0);
    expect(await sendMonthlyReport("2027-01-01")).toBe(1);
    expect(await sendMonthlyReport("2027-01-01")).toBe(0);
    expect(await sendMonthlyReport("2027-01-02")).toBe(0); // the days after the 1st never repeat it
    const mails = await db.select().from(schema.emailOutbox);
    expect(mails.filter((m) => m.subject === "التقرير الشهري — ديسمبر 2026").length).toBe(1);
  });
  it("still arrives when the job did not run on the 1st, within the four days after it", async () => {
    await staffActor("owner");
    expect(await sendMonthlyReport("2027-02-03")).toBe(1);
    expect(await sendMonthlyReport("2027-02-04")).toBe(0);
    expect(await sendMonthlyReport("2027-03-06")).toBe(0); // too late: the month has moved on
    const mails = await db.select().from(schema.emailOutbox);
    expect(mails.map((m) => m.subject)).toEqual(["التقرير الشهري — يناير 2027"]);
    expect(mails[0].body).toContain("تقرير شهر يناير 2027");
  });
});
