import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { inviteStaff, updateStaff, removeStaff, savePrice, closeDate } from "@/server/services/admin";
import { createManualBooking } from "@/server/services/bookings";
import { staffRecipients, permissionsOf } from "@/server/auth/core";
import { emailChoices } from "@/server/lib/staff-emails";
import { activity, activityPeople } from "@/server/services/activity";
import { DEFAULT_ROLES } from "@/server/lib/permissions";

const user = async (id: string) => (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0];
const role = async (key: string) => (await db.select().from(schema.roles).where(eq(schema.roles.key, key)))[0];

describe("staff list: deleting a deactivated member; a doctor without owner powers", () => {
  beforeEach(resetDb);

  it("only the owner deletes, only after deactivating; the person keeps their name in the log and can be invited again", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    yara.perms.add("users.manage");
    const jana = await staffActor("confirmation_staff");
    await db.update(schema.users).set({ name: "Jana", passwordHash: "x" }).where(eq(schema.users.id, jana.id));
    await expect(removeStaff(yara, jana.id)).rejects.toThrow("forbidden");
    await expect(removeStaff(owner, jana.id)).rejects.toThrow("deactivate_first");
    await expect(removeStaff(owner, owner.id)).rejects.toThrow("invalid_input");
    await updateStaff(owner, jana.id, { active: false });
    await removeStaff(owner, jana.id);
    const gone = await user(jana.id);
    expect(gone.removedAt).not.toBeNull();
    expect(gone).toMatchObject({ active: false, passwordHash: null, email: jana.user.email });
    // out of every later change, still named in the log's people list
    await expect(updateStaff(owner, jana.id, { active: true })).rejects.toThrow("not_found");
    expect((await activityPeople()).find((p) => p.id === jana.id)).toMatchObject({ removed: true, name: "Jana" });
    const log = await activity({ group: "staff" }, "ar");
    expect(log.rows[0]).toMatchObject({ action: "حذف موظف من القائمة", detail: `Jana · ${jana.user.email}` });
    expect(log.rows[0].who).toMatchObject({ email: owner.user.email });
    // the same address is invited again: the same record comes back with a fresh invitation
    const again = await inviteStaff(owner, { email: jana.user.email, name: "Jana", roleId: (await role("confirmation_staff")).id });
    expect(again.user.id).toBe(jana.id);
    expect(again.user).toMatchObject({ active: true, removedAt: null, passwordHash: null });
    expect(again.user.inviteTokenHash).toBeTruthy();
  });

  it("a doctor job exists without owner powers: medical files yes, money, settings and staff no", async () => {
    const doc = await role("doctor");
    expect(doc).toMatchObject({ isOwner: false, nameAr: "دكتور / دكتورة" });
    const d = await staffActor("doctor");
    const p = await permissionsOf(d.user);
    for (const yes of ["documents.view", "forms.view", "visits.mark_seen", "patients.view"]) expect(p.has(yes as never)).toBe(true);
    for (const no of ["reports.financial", "reports.profit", "payments.view", "prices.manage", "users.manage", "roles.manage", "schedule.manage", "audit.view"]) expect(p.has(no as never)).toBe(false);
    expect(DEFAULT_ROLES.filter((r) => r.isOwner).length).toBe(1);
    const s = await makeSession();
    await expect(savePrice(d, s.branchId, "regular", 1, true)).rejects.toThrow("forbidden");
  });
});

describe("each person chooses the automatic e-mails that reach them", () => {
  beforeEach(resetDb);

  it("the owner gets the four reports by default and may add the daily alerts; staff get only what their work covers", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    const jana = await staffActor("confirmation_staff");
    const all = (u: typeof owner, isOwner: boolean) => emailChoices(u.user.emailPrefs, isOwner, (p) => u.perms.has(p as never));
    expect(all(owner, true).filter((c) => c.on).map((c) => c.key)).toEqual(["morning_digest", "weekly_digest", "monthly_report", "weekly_backup"]);
    expect(all(owner, true).length).toBe(24); // the eight before, and sixteen optional alerts that start off
    expect(all(yara, false).map((c) => c.key)).toEqual(["new_booking", "schedule_move", "online_no_time", "phone_calls"]);
    expect(all(yara, false).every((c) => c.on)).toBe(true);
    expect(all(jana, false).map((c) => c.key)).toEqual(["schedule_move"]);
    // as before the choice existed
    expect(await staffRecipients("morning_digest")).toEqual([owner.user.email]);
    expect(await staffRecipients("new_booking")).toEqual([yara.user.email]);
    expect((await staffRecipients("schedule_move")).sort()).toEqual([yara.user.email, jana.user.email].sort());
    // each switch is the person's own
    await db.update(schema.users).set({ emailPrefs: { morning_digest: false, new_booking: true } }).where(eq(schema.users.id, owner.id));
    await db.update(schema.users).set({ emailPrefs: { schedule_move: false } }).where(eq(schema.users.id, yara.id));
    expect(await staffRecipients("morning_digest")).toEqual([]);
    expect((await staffRecipients("new_booking")).sort()).toEqual([owner.user.email, yara.user.email].sort());
    expect(await staffRecipients("schedule_move")).toEqual([jana.user.email]);
    // a switch for a kind outside one's work changes nothing
    await db.update(schema.users).set({ emailPrefs: { morning_digest: true, new_booking: true } }).where(eq(schema.users.id, jana.id));
    expect(await staffRecipients("morning_digest")).toEqual([]);
    expect((await staffRecipients("new_booking")).includes(jana.user.email)).toBe(false);
    // a deactivated person receives nothing
    await updateStaff(owner, yara.id, { active: false });
    expect(await staffRecipients("new_booking")).toEqual([owner.user.email]);
  });
});

describe("the activity log names who did each action and what changed", () => {
  beforeEach(resetDb);

  it("prices, closed days and bookings appear with the person's name, e-mail and the change", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    await db.update(schema.users).set({ name: "Dr Owner" }).where(eq(schema.users.id, owner.id));
    await db.update(schema.users).set({ name: "Yara" }).where(eq(schema.users.id, yara.id));
    const s = await makeSession();
    const [br] = await db.select().from(schema.branches).where(eq(schema.branches.id, s.branchId));
    await savePrice(owner, s.branchId, "regular", 2500, true);
    const p = await makePatient();
    const b = await createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: null, saveAs: "confirmed", complimentary: true });
    const far = await makeSession("mohandessin", 24 * 40);
    await closeDate(owner, { branchId: far.branchId, date: far.date });

    const prices = (await activity({ group: "prices" }, "ar")).rows;
    expect(prices.length).toBe(1);
    expect(prices[0]).toMatchObject({ action: "تغيير سعر", who: { name: "Dr Owner", email: owner.user.email, patient: false } });
    expect(prices[0].detail).toContain(br.nameAr);
    expect(prices[0].detail).toMatch(/من \d+ جنيه إلى 2500 جنيه/);

    const sched = (await activity({ group: "schedule" }, "ar")).rows;
    expect(sched[0]).toMatchObject({ action: "إغلاق يوم", who: { name: "Dr Owner" } });
    expect(sched[0].detail).toContain(far.date);

    const mine = (await activity({ who: yara.id }, "ar")).rows;
    expect(mine.map((r) => r.action)).toEqual(["تسجيل حجز مجاملة بدون مقابل", "إضافة حجز يدوي"]);
    expect(mine[0]).toMatchObject({ about: `Patient Test Name · ${b.code}`, href: `/dashboard/bookings/${b.id}`, who: { name: "Yara", email: yara.user.email } });
    expect((await activity({ who: owner.id }, "ar")).rows.every((r) => r.who?.email === owner.user.email)).toBe(true);
    // English names too, and nothing from another person leaks into a person's list
    expect((await activity({ group: "prices" }, "en")).rows[0].action).toBe("Price changed");
  });
});
