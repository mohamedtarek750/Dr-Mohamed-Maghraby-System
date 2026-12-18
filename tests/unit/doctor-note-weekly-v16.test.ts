import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { saveVisitNote, myNotesForVisits, myNotesForPatient } from "@/server/services/visit-notes";
import { anonymizeAccount, mergeProfiles } from "@/server/services/patients";
import { sendWeeklyDigest, sendMonthlyReport, weeklyDue } from "@/server/services/digest";
import { setSetting, DEFAULTS } from "@/server/services/settings";
import { addDays, cairoDate, cairoTime, cairoToUtc, weekdayOf } from "@/server/lib/time";

beforeEach(resetDb);

let seq = 0;
/** A confirmed visit `hours` from now (negative: in the past). */
async function visit(patientId: string, accountId: string | null, hours: number, extra: Partial<typeof schema.bookings.$inferInsert> = {}) {
  const s = await makeSession("mohandessin", hours);
  const [b] = await db.insert(schema.bookings).values({ code: `T16-${++seq}-${Date.now()}`, sessionId: s.id, visitType: "regular", patientId, accountId, status: "confirmed", price: 2000, amountPaid: 2000, source: "staff", ...extra }).returning();
  return { b, s };
}

describe("the doctor's private visit note", () => {
  it("is read back by its writer at the next visit, and by nobody else: not another owner, not the manager", async () => {
    const doctor = await staffActor("owner"), otherOwner = await staffActor("owner"), second = await staffActor("doctor"), manager = await staffActor("booking_staff");
    const { user, patient } = await makePatient();
    const first = await visit(patient.id, user.id, -24 * 30), now = await visit(patient.id, user.id, 2);
    await saveVisitNote(doctor, first.b.id, "  كان مركّزًا جدًا في هذه الزيارة.  ");
    // stored encrypted: a copy of the database does not show the words
    const [row] = await db.select().from(schema.visitNotes);
    expect(row.body.startsWith("enc:v1:")).toBe(true);
    expect(row.body).not.toContain("مركّز");
    // next visit: the writer sees it as the note from the visit before
    const today = [{ id: now.b.id, patientId: patient.id }];
    const mine = (await myNotesForVisits(doctor, today, now.s.date))!;
    expect(mine[now.b.id]).toEqual({ mine: "", prev: { date: first.s.date, text: "كان مركّزًا جدًا في هذه الزيارة." } });
    expect((await myNotesForPatient(doctor, patient.id)).map((n) => n.text)).toEqual(["كان مركّزًا جدًا في هذه الزيارة."]);
    // another owner and a second doctor hold the permission, yet see none of it; each keeps their own
    for (const other of [otherOwner, second]) {
      expect(await myNotesForVisits(other, today, now.s.date)).toEqual({});
      expect(await myNotesForPatient(other, patient.id)).toEqual([]);
    }
    await saveVisitNote(second, first.b.id, "ملاحظة الطبيب الثاني");
    expect((await myNotesForPatient(doctor, patient.id)).map((n) => n.text)).toEqual(["كان مركّزًا جدًا في هذه الزيارة."]);
    expect((await myNotesForPatient(second, patient.id)).map((n) => n.text)).toEqual(["ملاحظة الطبيب الثاني"]);
    // the manager may neither write nor read
    await expect(saveVisitNote(manager, now.b.id, "x")).rejects.toMatchObject({ code: "forbidden" });
    expect(await myNotesForVisits(manager, today, now.s.date)).toBeNull();
    expect(await myNotesForPatient(manager, patient.id)).toEqual([]);
    // nothing about it reaches the activity log
    expect((await db.select().from(schema.auditLog)).filter((a) => /note/i.test(a.action))).toHaveLength(0);
  });

  it("is edited in place, removed when emptied, and shown on its own visit", async () => {
    const doctor = await staffActor("owner");
    const { user, patient } = await makePatient();
    const v = await visit(patient.id, user.id, 2);
    await saveVisitNote(doctor, v.b.id, "أول صياغة");
    await saveVisitNote(doctor, v.b.id, "صياغة معدّلة");
    expect(await db.select().from(schema.visitNotes)).toHaveLength(1);
    expect((await myNotesForVisits(doctor, [{ id: v.b.id, patientId: patient.id }], v.s.date))![v.b.id]).toEqual({ mine: "صياغة معدّلة", prev: null });
    await saveVisitNote(doctor, v.b.id, "   ");
    expect(await db.select().from(schema.visitNotes)).toHaveLength(0);
    // only on a confirmed visit
    await db.update(schema.bookings).set({ status: "cancelled" }).where(eq(schema.bookings.id, v.b.id));
    await expect(saveVisitNote(doctor, v.b.id, "x")).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("stays with the visits when duplicate files are merged, and goes when the patient's account is deleted", async () => {
    const doctor = await staffActor("owner");
    const { user, patient } = await makePatient();
    const [dup] = await db.insert(schema.patientProfiles).values({ fullName: "Duplicate Staff Record", age: 30, phone: "01000000777" }).returning();
    const old = await visit(dup.id, null, -24 * 20);
    await saveVisitNote(doctor, old.b.id, "ملاحظة على الملف المكرر");
    await mergeProfiles(doctor, patient.id, dup.id);
    expect((await myNotesForPatient(doctor, patient.id)).map((n) => n.text)).toEqual(["ملاحظة على الملف المكرر"]);
    await anonymizeAccount(doctor.id, user.id);
    expect(await db.select().from(schema.visitNotes)).toHaveLength(0);
  });
});

describe("weekly summary", () => {
  /** Settings that make the summary fall due at this very hour. */
  const dueNow = (now: Date) => ({ ...DEFAULTS.weeklyDigest, day: weekdayOf(cairoDate(now)), hour: Number(cairoTime(now).slice(0, 2)) });

  it("falls due on the chosen weekday and hour, Cairo time", () => {
    const sat = "2026-12-19"; // a Saturday
    expect(weeklyDue(6, 8, cairoToUtc(sat, "08:05")).date).toBe(sat);
    expect(weeklyDue(6, 8, cairoToUtc(sat, "07:55")).date).toBe(addDays(sat, -7)); // not yet this week's hour
    expect(weeklyDue(6, 8, cairoToUtc(addDays(sat, 2), "12:00")).date).toBe(sat);
    expect(weeklyDue(1, 21, cairoToUtc(addDays(sat, 2), "21:00")).date).toBe(addDays(sat, 2)); // Monday 9 pm
  });

  it("goes once a week at the chosen hour, never before it, and at most a day and a half late", async () => {
    const owner = await staffActor("owner");
    const { user, patient } = await makePatient();
    await visit(patient.id, user.id, -48, { seenAt: new Date() });
    const now = new Date();
    const cfg = dueNow(now);
    await setSetting("weeklyDigest", cfg);
    const due = weeklyDue(cfg.day, cfg.hour, now);
    expect(await sendWeeklyDigest(new Date(due.at.getTime() - 30 * 60_000))).toBe(0); // half an hour early
    expect(await sendWeeklyDigest(now)).toBe(1);
    expect(await sendWeeklyDigest(now)).toBe(0); // the hourly and the daily job may both call it
    expect(await sendWeeklyDigest(new Date(now.getTime() + 20 * 3600_000))).toBe(0);
    const mails = (await db.select().from(schema.emailOutbox)).filter((m) => m.to === owner.user.email && m.subject.startsWith("الملخص الأسبوعي"));
    expect(mails).toHaveLength(1);
    // a week whose hour was missed is still sent by a later run the same day or the next morning, but not after that
    await db.delete(schema.settings).where(eq(schema.settings.key, `weekly_digest_${due.date}`));
    expect(await sendWeeklyDigest(new Date(due.at.getTime() + 40 * 3600_000))).toBe(0);
    expect(await sendWeeklyDigest(new Date(due.at.getTime() + 20 * 3600_000))).toBe(1);
  });

  it("says nothing about a week with nothing in it, and changing the chosen day never sends a second summary", async () => {
    await staffActor("owner");
    const now = new Date();
    await setSetting("weeklyDigest", dueNow(now));
    expect(await sendWeeklyDigest(now)).toBe(0); // the clinic was closed: nothing happened and nothing is booked
    expect((await db.select().from(schema.emailOutbox)).filter((m) => m.subject.startsWith("الملخص الأسبوعي"))).toHaveLength(0);
    await db.delete(schema.settings).where(eq(schema.settings.key, `weekly_digest_${cairoDate(now)}`));
    const { user, patient } = await makePatient();
    await visit(patient.id, user.id, -48, { seenAt: new Date() });
    await visit(patient.id, user.id, 24 * 9); // booked for the week after next
    expect(await sendWeeklyDigest(now)).toBe(1);
    // the doctor moves the summary to the next weekday: its hour comes a day later and stays silent
    const next = new Date(now.getTime() + 24 * 3600_000);
    await setSetting("weeklyDigest", dueNow(next));
    expect(await sendWeeklyDigest(next)).toBe(0);
    expect(await sendWeeklyDigest(new Date(next.getTime() + 3600_000))).toBe(0);
    // from the week after, it goes on the new day as usual
    expect(await sendWeeklyDigest(new Date(next.getTime() + 7 * 86_400_000))).toBe(1);
  });

  it("can be switched off for the clinic or by each owner, and holds only the parts chosen", async () => {
    const owner = await staffActor("owner"), quiet = await staffActor("owner");
    await db.update(schema.users).set({ emailPrefs: { weekly_digest: false } }).where(eq(schema.users.id, quiet.id));
    const { user, patient } = await makePatient();
    const other = await makePatient();
    const paidAt = new Date(Date.now() - 2 * 86_400_000);
    const came = await visit(patient.id, user.id, -48, { seenAt: new Date(), progressRating: -1 });
    await visit(other.patient.id, other.user.id, -49, { progressRating: 6 });
    await visit(other.patient.id, other.user.id, -72, { noShowAt: new Date() });
    await visit(patient.id, user.id, 24 * 3); // next week
    await db.insert(schema.payments).values({ bookingId: came.b.id, provider: "manual", channel: "manual", method: "cash", amount: 2000, status: "succeeded", processedAt: paidAt });
    const now = new Date();
    await setSetting("weeklyDigest", { ...dueNow(now), enabled: false });
    expect(await sendWeeklyDigest(now)).toBe(0);
    await setSetting("weeklyDigest", { ...dueNow(now), sections: { visits: true, absent: true, money: false, compare: true, progress: true, upcoming: true } });
    expect(await sendWeeklyDigest(now)).toBe(1);
    const all = (await db.select().from(schema.emailOutbox)).filter((m) => m.subject.startsWith("الملخص الأسبوعي"));
    expect(all.map((m) => m.to)).toEqual([owner.user.email]);
    const text = all[0].body;
    expect(all[0].subject).toBe("الملخص الأسبوعي: 2 زيارة");
    expect(text).toContain("• حضر: 2");
    expect(text).toContain("• حجزوا ولم يحضروا: 1");
    expect(text).toContain("• أجاب: 2 — متوسط التحسّن: 60%");
    expect(text).toContain("• قالوا إنهم أسوأ: 1 — Patient Test Name");
    expect(text).toContain("• حجوزات مؤكدة حتى الآن: 1");
    expect(text).not.toContain("الدخل"); // switched off
    expect(text).not.toContain("آخر أربعة أسابيع");
  });

  it("the monthly report arrives on the 1st, or as the last four weeks inside the weekly summary", async () => {
    const owner = await staffActor("owner");
    const { user, patient } = await makePatient();
    const old = await visit(patient.id, user.id, -24 * 20, { seenAt: new Date() }); // three weeks ago: in the four weeks, not in the week
    await db.insert(schema.payments).values({ bookingId: old.b.id, provider: "manual", channel: "manual", method: "cash", amount: 2000, status: "succeeded", processedAt: new Date(Date.now() - 20 * 86_400_000) });
    const now = new Date();
    await setSetting("weeklyDigest", dueNow(now));
    await setSetting("monthlyReport", { enabled: true, mode: "with_weekly" });
    expect(await sendMonthlyReport("2027-01-01")).toBe(0); // no separate e-mail on the 1st
    expect(await sendWeeklyDigest(now)).toBe(1);
    const [mail] = (await db.select().from(schema.emailOutbox)).filter((m) => m.to === owner.user.email && m.subject.startsWith("الملخص الأسبوعي"));
    const [week, four] = mail.body.split("آخر أربعة أسابيع");
    expect(week).toContain("• حضر: 0");
    expect(week).toContain("• المدفوعات المستلمة: 0 جنيه");
    expect(four).toContain("• حضر: 1");
    expect(four).toContain("• المدفوعات المستلمة: 2,000 جنيه");
    expect(four).not.toContain("الأسبوع القادم");
    // with the weekly summary switched off, the report goes back to the 1st instead of disappearing
    await setSetting("weeklyDigest", { ...dueNow(now), enabled: false });
    expect(await sendMonthlyReport("2027-01-01")).toBe(1);
    // and the usual choice still sends it on the 1st
    await setSetting("weeklyDigest", dueNow(now));
    await setSetting("monthlyReport", { enabled: true, mode: "month_start" });
    expect(await sendMonthlyReport("2027-02-01")).toBe(1);
  });
});

describe("monthly report inside the weekly summary", () => {
  it("someone who switched the weekly summary off for themselves still gets the report on the 1st", async () => {
    await staffActor("owner");
    const quiet = await staffActor("owner");
    await db.update(schema.users).set({ emailPrefs: { weekly_digest: false } }).where(eq(schema.users.id, quiet.id));
    await setSetting("monthlyReport", { enabled: true, mode: "with_weekly" });
    expect(await sendMonthlyReport("2027-03-01")).toBe(1);
    const mails = (await db.select().from(schema.emailOutbox)).filter((m) => m.subject.startsWith("التقرير الشهري"));
    expect(mails.map((m) => m.to)).toEqual([quiet.user.email]);
  });
});

describe("the doctor's switch for the whole Questions & answers section", () => {
  it("empties every public list while off, keeps the per-question choices, and only the owner may flip it", async () => {
    const { shownQuestions } = await import("@/server/web/questions");
    const { saveSetting, setQuestionHidden } = await import("@/server/services/admin");
    const { getSetting } = await import("@/server/services/settings");
    const { listQuestions, findQuestion } = await import("@/lib/questions");
    const owner = await staffActor("owner"), manager = await staffActor("booking_staff");
    const before = listQuestions(false, await shownQuestions());
    expect(before.length).toBeGreaterThan(1);
    await setQuestionHidden(owner, before[0].slug, true);
    const rules = await getSetting("clinicRules");
    expect(rules.siteQuestions).toBe(true); // on unless the doctor says otherwise
    manager.perms.add("roles.manage" as never);
    await expect(saveSetting(manager, "clinicRules", { ...rules, siteQuestions: false })).rejects.toMatchObject({ code: "owner_only" });
    await saveSetting(owner, "clinicRules", { ...rules, siteQuestions: false });
    expect(await shownQuestions()).toEqual([]); // menu link, home list, hub, pages, site map all read from this
    expect(findQuestion(before[1].slug, false, await shownQuestions())).toBeUndefined();
    await saveSetting(owner, "clinicRules", { ...rules, siteQuestions: true });
    const after = listQuestions(false, await shownQuestions());
    expect(after.map((q) => q.slug)).toEqual(before.slice(1).map((q) => q.slug)); // back as it was, the hidden one still hidden
  });
});
