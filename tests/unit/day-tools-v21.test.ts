import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { createManualBooking, setReturn } from "@/server/services/bookings";
import { returnsDue } from "@/server/services/business";
import { searchPatients } from "@/server/services/patients";
import { saveSetting } from "@/server/services/admin";
import { homeFigures } from "@/server/services/home-figures";
import { moneyTabsFor } from "@/lib/money-tabs";
import { addDays, cairoDate } from "@/server/lib/time";

beforeEach(resetDb);

type Actor = Awaited<ReturnType<typeof staffActor>>;
const book = async (a: Actor, sessionId: string, patientId?: string) =>
  createManualBooking(a, { sessionId, visitType: "regular", patientId: patientId ?? (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
const get = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];
const code = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return (e as { code?: string }).code; } };

describe("the doctor sets when a patient should come back", () => {
  it("counts from the visit's day, can be changed or cleared, and only by whoever finishes visits", async () => {
    const owner = await staffActor("owner"), manager = await staffActor("booking_staff");
    const s = await makeSession("mohandessin", -1);
    const b = await book(owner, s.id);
    expect(await setReturn(owner, b.id, 14)).toBe(addDays(s.date, 14));
    expect((await get(b.id)).returnBy).toBe(addDays(s.date, 14));
    expect(await code(setReturn(manager, b.id, 30))).toBe("forbidden");
    expect(await code(setReturn(owner, b.id, 11))).toBe("invalid_input");
    expect(await setReturn(owner, b.id, null)).toBeNull();
    expect((await get(b.id)).returnSetBy).toBeNull();
    const later = await book(owner, (await makeSession("mohandessin", 72)).id);
    expect(await code(setReturn(owner, later.id, 7))).toBe("not_started_yet");
  });

  it("lists a patient once the date comes near, and drops them once they book again", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession("mohandessin", -1);
    const soon = await book(owner, s.id), far = await book(owner, s.id);
    await setReturn(owner, soon.id, 7);
    await setReturn(owner, far.id, 60);
    let due = await returnsDue();
    expect(due.map((r) => r.id)).toEqual([soon.patientId]);
    expect(due[0]).toMatchObject({ returnBy: addDays(s.date, 7), late: false });
    // a week later the date has passed: still listed, now as late
    due = await returnsDue(7, addDays(cairoDate(), 9));
    expect(due.find((r) => r.id === soon.patientId)?.late).toBe(true);
    // booking the next visit takes the patient off the list
    await book(owner, (await makeSession("mohandessin", 72)).id, soon.patientId);
    expect((await returnsDue()).map((r) => r.id)).not.toContain(soon.patientId);
  });
});

describe("search from any page", () => {
  it("finds by name, file number and booking code; by mobile only for those who may see numbers", async () => {
    const owner = await staffActor("owner");
    const b = await book(owner, (await makeSession("mohandessin", 72)).id);
    const [p] = await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.id, b.patientId));
    expect((await searchPatients(p.phone, 5)).map((x) => x.id)).toContain(p.id);
    expect((await searchPatients(p.phone, 5, { byPhone: false })).map((x) => x.id)).not.toContain(p.id);
    expect((await searchPatients(`P-${String(p.fileNo).padStart(5, "0")}`, 5, { byPhone: false }))[0]?.id).toBe(p.id);
    expect((await searchPatients(b.code.toLowerCase(), 5, { byPhone: false }))[0]?.id).toBe(p.id);
  });
});

describe("one money page, a tab per permission", () => {
  it("the doctor sees three tabs, the manager only expenses, confirmation staff none", async () => {
    const [owner, manager, caller] = await Promise.all([staffActor("owner"), staffActor("booking_staff"), staffActor("confirmation_staff")]);
    expect(moneyTabsFor(owner.perms).map((t) => t.key)).toEqual(["profit", "revenue", "expenses"]);
    expect(moneyTabsFor(manager.perms).map((t) => t.key)).toEqual(["expenses"]);
    expect(moneyTabsFor(caller.perms)).toEqual([]);
  });
});

describe("the doctor's figures on the home page", () => {
  it("counts this month's visits and income, and keeps a target only the owner may set", async () => {
    const owner = await staffActor("owner"), manager = await staffActor("booking_staff");
    const s = await makeSession("mohandessin", -1);
    const b = await book(owner, s.id);
    const f = await homeFigures();
    expect(f.week.cur.visits).toBe(1);
    expect(f.week.cur.net).toBe((await get(b.id)).amountPaid);
    expect(f.target).toBe(0);
    await saveSetting(owner, "monthTarget", { amount: 150000 });
    expect((await homeFigures()).target).toBe(150000);
    expect(await code(saveSetting(manager, "monthTarget", { amount: 1 }))).toBe("forbidden");
  });
});
