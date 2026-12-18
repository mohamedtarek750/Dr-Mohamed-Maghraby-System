import { beforeEach, describe, expect, it } from "vitest";
import { and, asc, eq, gt } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor, branch } from "./helpers";
import { cancelByStaff, createManualBooking } from "@/server/services/bookings";
import { emailAccessList, inviteStaff, overrideCapacity, savePrice, setEmailAccess } from "@/server/services/admin";
import { staffRecipients } from "@/server/auth/core";
import { alertPatientAdded } from "@/server/services/owner-alerts";
import { saveProgress } from "@/server/services/portal";
import { joinWaitlist } from "@/server/services/waitlist";
import { afterBookingPlaced } from "@/server/services/owner-alerts";
import { mergePeriods } from "@/server/services/schedule-changes";
import { ensureSessions, forgetSessionsMemo } from "@/server/services/schedule";
import { followUpLists } from "@/server/services/business";
import { sendDailyDigestIfDue, sendDayEnd, sendPeriodDigests, sendMonthlyReport, sendQuietPeriods, sendTransferWaiting, sendWeeklyAlerts, sendWeeklyDigest } from "@/server/services/digest";
import { setSetting, DEFAULTS } from "@/server/services/settings";
import { emailChoices, grantable, STAFF_EMAILS } from "@/server/lib/staff-emails";
import { REST_CYCLE_DEFAULT } from "@/server/lib/rest-cycle";
import { addDays, cairoDate, cairoTime, cairoToUtc, monthsBefore, weekdayOf } from "@/server/lib/time";

beforeEach(resetDb);

const NEW_KINDS = ["reception_booking", "period_full", "day_full", "schedule_change", "staff_added", "income_low", "lapsed_patients",
  "day_end", "abroad_online", "waitlist_demand", "transfer_waiting", "money_exception", "sensitive_change", "period_quiet", "patient_worse", "patient_added"] as const;
const outbox = () => db.select().from(schema.emailOutbox);
const mailsTo = async (email: string) => (await outbox()).filter((m) => m.to === email);
/** An owner who switched the given e-mails on. */
async function ownerWith(...kinds: string[]) {
  const o = await staffActor("owner");
  await db.update(schema.users).set({ emailPrefs: Object.fromEntries(kinds.map((k) => [k, true])) }).where(eq(schema.users.id, o.id));
  return o;
}
let seq = 0;
/** A confirmed visit `hours` from now (negative: in the past). */
async function visit(patientId: string, hours: number, extra: Partial<typeof schema.bookings.$inferInsert> = {}) {
  const s = await makeSession("mohandessin", hours);
  const [b] = await db.insert(schema.bookings).values({ code: `T19-${++seq}-${Date.now()}`, sessionId: s.id, visitType: "regular", patientId, status: "confirmed", price: 2000, amountPaid: 2000, source: "staff", ...extra }).returning();
  return { b, s };
}
/** A confirmed visit on an exact past date, with the money received that day. */
async function visitOn(date: string, amount: number, visitType: "regular" | "urgent" = "regular") {
  const { patient } = await makePatient();
  const b0 = await branch("mohandessin");
  const at = cairoToUtc(date, "13:00");
  const [s] = await db.insert(schema.sessions).values({ branchId: b0.id, date, startTime: `13:${String(++seq).padStart(2, "0")}`, endTime: "15:00", startsAt: at, endsAt: new Date(at.getTime() + 7200_000), capacityRegular: 13, capacityUrgent: 2 }).returning();
  const [b] = await db.insert(schema.bookings).values({ code: `M19-${seq}-${Date.now()}`, sessionId: s.id, visitType, patientId: patient.id, status: "confirmed", price: amount, amountPaid: amount, source: "staff" }).returning();
  await db.insert(schema.payments).values({ bookingId: b.id, provider: "manual", channel: "manual", method: "cash", amount, status: "succeeded", processedAt: at });
  return patient;
}
const pay = (bookingId: string, amount: number, daysAgo: number) =>
  db.insert(schema.payments).values({ bookingId, provider: "manual", channel: "manual", method: "cash", amount, status: "succeeded", processedAt: new Date(Date.now() - daysAgo * 86_400_000) });
const dueNow = (now: Date) => ({ ...DEFAULTS.weeklyDigest, day: weekdayOf(cairoDate(now)), hour: Number(cairoTime(now).slice(0, 2)) });
const hourNow = (now: Date) => Number(cairoTime(now).slice(0, 2));

describe("the new alerts are the doctor's choice", () => {
  it("are offered to the owner only, and every one starts switched off", async () => {
    const owner = emailChoices(null, true, () => true);
    for (const k of NEW_KINDS) expect(owner.find((c) => c.key === k)).toMatchObject({ on: false });
    const manager = emailChoices(null, false, () => true);
    for (const k of NEW_KINDS) expect(manager.some((c) => c.key === k)).toBe(false);
    // every kind sits in one of the page's four groups
    expect(STAFF_EMAILS.every((k) => ["reports", "bookings", "team", "watch"].includes(k.group))).toBe(true);
  });

  it("nothing new arrives until it is switched on", async () => {
    const doctor = await staffActor("owner"), other = await staffActor("owner");
    const [role] = await db.select().from(schema.roles).where(eq(schema.roles.key, "booking_staff"));
    await inviteStaff(other, { email: "new.one@test.local", name: "موظف جديد", roleId: role.id });
    const { patient } = await makePatient();
    await createManualBooking(other, { sessionId: (await makeSession("mohandessin", 72, [1, 0])).id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    expect(await mailsTo(doctor.user.email)).toHaveLength(0);
  });
});

describe("alerts about what others do", () => {
  it("a new team member: the doctor hears who added whom, and the person who did it gets no alert", async () => {
    const doctor = await ownerWith("staff_added"), other = await ownerWith("staff_added");
    const [role] = await db.select().from(schema.roles).where(eq(schema.roles.key, "booking_staff"));
    await inviteStaff(other, { email: "new.one@test.local", name: "موظف جديد", roleId: role.id });
    const [mail] = await mailsTo(doctor.user.email);
    expect(mail.subject).toBe("إضافة شخص إلى الفريق: موظف جديد");
    expect(mail.body).toContain("البريد: new.one@test.local");
    expect(mail.body).toContain(`من أضافه: ${other.user.email}`);
    expect((await mailsTo(other.user.email)).filter((m) => m.subject.startsWith("إضافة شخص"))).toHaveLength(0);
  });

  it("merged periods: what they were, what they are now, and who did it", async () => {
    await setSetting("restCycle", { ...REST_CYCLE_DEFAULT, enabled: false });
    const doctor = await ownerWith("schedule_change"), yara = await staffActor("owner");
    const br = await branch("mohandessin");
    forgetSessionsMemo();
    await ensureSessions(cairoDate(), addDays(cairoDate(), 30), [br.id]);
    const [first] = await db.select().from(schema.sessions)
      .where(and(eq(schema.sessions.branchId, br.id), eq(schema.sessions.startTime, "13:00"), gt(schema.sessions.startsAt, new Date(Date.now() + 24 * 3600_000)))).orderBy(asc(schema.sessions.startsAt));
    const day = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, br.id), eq(schema.sessions.date, first.date), eq(schema.sessions.status, "open"))).orderBy(asc(schema.sessions.startTime));
    await mergePeriods(yara, { branchId: br.id, date: first.date, sessionIds: day.map((s) => s.id), startTime: "15:00", endTime: "18:00", capacityRegular: 20, capacityUrgent: 2 });
    const [mail] = (await mailsTo(doctor.user.email)).filter((m) => m.subject.startsWith("تغيير في المواعيد"));
    expect(mail.subject).toContain("دمج فترات في يوم واحد");
    expect(mail.body).toContain(`من قام به: ${yara.user.email}`);
    expect(mail.body).toContain("كان: 1:00 م – 3:00 م و 6:00 م – 8:00 م");
    expect(mail.body).toContain("صار: 3:00 م – 6:00 م");
    expect(mail.body).toContain("الأماكن الآن: 20 عادي، 2 مستعجل");
    // the doctor's own change sends them nothing
    await db.delete(schema.emailOutbox);
    const [later] = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, br.id), eq(schema.sessions.status, "open"), gt(schema.sessions.date, first.date))).orderBy(asc(schema.sessions.startsAt));
    await overrideCapacity(doctor, later.id, { capacityRegular: 5, capacityUrgent: 1 });
    expect(await mailsTo(doctor.user.email)).toHaveLength(0);
    // and someone else changing the places of one period is reported with the numbers before and after
    await overrideCapacity(yara, later.id, { capacityRegular: 9, capacityUrgent: 1 });
    const [cap] = await mailsTo(doctor.user.email);
    expect(cap.subject).toContain("تغيير عدد أماكن فترة ليوم واحد");
    expect(cap.body).toContain("الأماكن قبل: 5 عادي، 1 مستعجل");
    expect(cap.body).toContain("الأماكن الآن: 9 عادي، 1 مستعجل");
  });

  it("a booking recorded by reception, then the period and the day filling up — each said once", async () => {
    const doctor = await ownerWith("reception_booking", "period_full", "day_full");
    const yara = await staffActor("booking_staff");
    const s = await makeSession("mohandessin", 72, [2, 0]);
    const book = async () => createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    const b1 = await book();
    let mine = await mailsTo(doctor.user.email);
    expect(mine.map((m) => m.subject)).toEqual([`حجز سجّله الاستقبال — ${b1.code}`]); // one of two places: not full yet
    expect(mine[0].body).toContain(`من سجّله: ${yara.user.email}`);
    await book();
    mine = await mailsTo(doctor.user.email);
    expect(mine.filter((m) => m.subject.startsWith("اكتملت فترة"))).toHaveLength(1);
    expect(mine.filter((m) => m.subject.startsWith("اكتمل يوم"))).toHaveLength(1);
    expect(mine.find((m) => m.subject.startsWith("اكتملت فترة"))!.body).toContain("الحجوزات المؤكدة: 2 من 2");
    // a place is freed and taken again: the doctor was already told about this period and this day
    await db.update(schema.bookings).set({ status: "cancelled" }).where(eq(schema.bookings.id, b1.id));
    await book();
    mine = await mailsTo(doctor.user.email);
    expect(mine.filter((m) => m.subject.startsWith("اكتملت فترة"))).toHaveLength(1);
    expect(mine.filter((m) => m.subject.startsWith("اكتمل يوم"))).toHaveLength(1);
    expect(mine.filter((m) => m.subject.startsWith("حجز سجّله الاستقبال"))).toHaveLength(3);
  });

  it("a full period on a day that still has room elsewhere is not a full day", async () => {
    const doctor = await ownerWith("period_full", "day_full");
    const yara = await staffActor("booking_staff");
    const s = await makeSession("mohandessin", 72, [1, 0]);
    await makeSession("mohandessin", 72.5, [3, 0]);
    await createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    const mine = await mailsTo(doctor.user.email);
    expect(mine.filter((m) => m.subject.startsWith("اكتملت فترة"))).toHaveLength(1);
    expect(mine.filter((m) => m.subject.startsWith("اكتمل يوم"))).toHaveLength(0);
  });
});

describe("the daily summary at the doctor's hour", () => {
  it("goes once, from the chosen hour on, and not at all as one e-mail when that form is off", async () => {
    const doctor = await staffActor("owner");
    const now = new Date();
    await makeSession("mohandessin", 0);
    await setSetting("dailyDigest", { ...DEFAULTS.dailyDigest, hour: hourNow(now) + 1 });
    expect(await sendDailyDigestIfDue(now)).toBe(0); // not yet
    await setSetting("dailyDigest", { ...DEFAULTS.dailyDigest, hour: hourNow(now), wholeDay: false, perPeriod: true });
    expect(await sendDailyDigestIfDue(now)).toBe(0); // only the e-mail before each period was chosen
    await setSetting("dailyDigest", { ...DEFAULTS.dailyDigest, hour: hourNow(now) });
    expect(await sendDailyDigestIfDue(now)).toBe(1);
    expect(await sendDailyDigestIfDue(now)).toBe(0); // the hourly and the daily job both call it
    expect((await mailsTo(doctor.user.email)).filter((m) => m.subject.startsWith("ملخص اليوم"))).toHaveLength(1);
  });

  it("stays silent when the doctor switched the daily summary off", async () => {
    const doctor = await staffActor("owner");
    await db.update(schema.users).set({ emailPrefs: { morning_digest: false } }).where(eq(schema.users.id, doctor.id));
    const now = new Date();
    await makeSession("mohandessin", 0);
    await setSetting("dailyDigest", { hour: hourNow(now), wholeDay: true, perPeriod: true, leadHours: 2 });
    expect(await sendDailyDigestIfDue(now)).toBe(0);
    expect(await sendPeriodDigests(now)).toBe(0);
    expect(await outbox()).toHaveLength(0);
  });

  it("one e-mail before each period that has patients, once, within the chosen lead time", async () => {
    const doctor = await staffActor("owner");
    const { patient } = await makePatient(), second = await makePatient();
    const soon = await visit(patient.id, 0.5);
    await makeSession("mohandessin", 0.6); // no patients: nothing to send
    await visit(second.patient.id, 3); // later today: not yet
    const now = new Date();
    if (cairoDate(new Date(now.getTime() + 3 * 3600_000)) !== cairoDate(now)) return; // run in the last hours of the Cairo day: the periods fall on tomorrow
    expect(await sendPeriodDigests(now)).toBe(0); // the form is off by default
    await setSetting("dailyDigest", { ...DEFAULTS.dailyDigest, perPeriod: true, leadHours: 1 });
    expect(await sendPeriodDigests(now)).toBe(1);
    expect(await sendPeriodDigests(now)).toBe(0);
    const mine = (await mailsTo(doctor.user.email)).filter((m) => m.subject.startsWith("فترة "));
    expect(mine).toHaveLength(1);
    expect(mine[0].subject).toContain("1 مريض");
    expect(mine[0].body).toContain("Patient Test Name");
    expect(soon.s.id).toBeTruthy();
    // an hour and a half later the next period is still more than an hour away; at two and a half hours it is due
    expect(await sendPeriodDigests(new Date(now.getTime() + 1.5 * 3600_000))).toBe(0);
    expect(await sendPeriodDigests(new Date(now.getTime() + 2.5 * 3600_000))).toBe(1);
  });
});

describe("comparisons in the reports", () => {
  it("the weekly summary compares with the week before: how many more patients and the income as a percentage", async () => {
    const doctor = await staffActor("owner");
    const a = await makePatient(), b = await makePatient(), c = await makePatient();
    const v1 = await visit(a.patient.id, -48), v2 = await visit(b.patient.id, -50, { visitType: "urgent" });
    const old = await visit(c.patient.id, -24 * 9);
    await pay(v1.b.id, 2000, 2); await pay(v2.b.id, 1000, 2); await pay(old.b.id, 2000, 9);
    const now = new Date();
    await setSetting("weeklyDigest", dueNow(now));
    expect(await sendWeeklyDigest(now)).toBe(1);
    const [mail] = (await mailsTo(doctor.user.email)).filter((m) => m.subject.startsWith("الملخص الأسبوعي"));
    expect(mail.body).toContain("• عادي: 1 — مستعجل: 1");
    expect(mail.body).toContain("مقارنة بالأسبوع السابق");
    expect(mail.body).toContain("• الزيارات: أكثر بـ 1 عن الأسبوع السابق");
    expect(mail.body).toContain("• صافي الدخل: أعلى بنسبة 50% عن الأسبوع السابق");
  });

  it("the first week has nothing before it, so no comparison is shown; and the doctor may leave the comparison out", async () => {
    const doctor = await staffActor("owner");
    const a = await makePatient();
    const v1 = await visit(a.patient.id, -48);
    await pay(v1.b.id, 2000, 2);
    const now = new Date();
    await setSetting("weeklyDigest", dueNow(now));
    expect(await sendWeeklyDigest(now)).toBe(1);
    const [first] = (await mailsTo(doctor.user.email)).filter((m) => m.subject.startsWith("الملخص الأسبوعي"));
    expect(first.body).not.toContain("مقارنة");
    // with a week before it, but the comparison switched off
    await db.delete(schema.emailOutbox);
    await db.delete(schema.settings).where(eq(schema.settings.key, `weekly_digest_${cairoDate(now)}`));
    const old = await visit((await makePatient()).patient.id, -24 * 9);
    await pay(old.b.id, 1000, 9);
    await setSetting("weeklyDigest", { ...dueNow(now), sections: { ...DEFAULTS.weeklyDigest.sections, compare: false } });
    expect(await sendWeeklyDigest(now)).toBe(1);
    const [second] = (await mailsTo(doctor.user.email)).filter((m) => m.subject.startsWith("الملخص الأسبوعي"));
    expect(second.body).not.toContain("مقارنة");
  });

  it("the monthly report says how patients, income and profit moved against the month before — not in the first month", async () => {
    const doctor = await staffActor("owner");
    const thisMonth = cairoDate().slice(0, 7), last = monthsBefore(`${thisMonth}-01`, 1).slice(0, 7), before = monthsBefore(`${thisMonth}-01`, 2).slice(0, 7);
    await visitOn(`${last}-10`, 2000); await visitOn(`${last}-11`, 2000, "urgent"); await visitOn(`${last}-12`, 2000);
    expect(await sendMonthlyReport(`${thisMonth}-01`)).toBe(1);
    let [mail] = (await mailsTo(doctor.user.email)).filter((m) => m.subject.startsWith("التقرير الشهري"));
    expect(mail.body).toContain("الحالات التي تم الكشف عليها: 3");
    expect(mail.body).toContain("• عادي: 2 — مستعجل: 1");
    expect(mail.body).not.toContain("مقارنة"); // nothing recorded for the month before
    // the same month again, now with a month before it: one visit and half the income
    await db.delete(schema.emailOutbox);
    await db.delete(schema.settings).where(eq(schema.settings.key, `monthly_report_${last}`));
    await visitOn(`${before}-10`, 3000);
    expect(await sendMonthlyReport(`${thisMonth}-01`)).toBe(1);
    [mail] = (await mailsTo(doctor.user.email)).filter((m) => m.subject.startsWith("التقرير الشهري"));
    expect(mail.body).toContain("• الحالات: أكثر بـ 2 عن شهر");
    expect(mail.body).toContain("• الإيرادات: أعلى بنسبة 100% عن شهر");
    expect(mail.body).toMatch(/• صافي الربح: (أعلى|أقل|مثل)/);
  });
});

describe("weekly alerts the doctor sets a limit for", () => {
  it("income under the floor, and patients who this week reached the chosen months without a visit", async () => {
    const doctor = await ownerWith("income_low", "lapsed_patients");
    const today = cairoDate();
    const daysBack = (date: string) => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 86_400_000);
    const fresh = await makePatient(), old = await makePatient(), recent = await makePatient();
    await visit(fresh.patient.id, -24 * daysBack(addDays(monthsBefore(today, 3), -3))); // crossed three months three days ago
    await visit(old.patient.id, -24 * daysBack(monthsBefore(today, 5))); // long gone: counted, not new
    await visit(recent.patient.id, -24 * 20);
    const now = new Date();
    await setSetting("weeklyDigest", { ...dueNow(now), enabled: false }); // the alerts keep the summary's hour even when it is off
    await setSetting("mailAlerts", { ...DEFAULTS.mailAlerts, lapsedMonths: 3, incomeFloorWeekly: 5000 });
    expect(await sendWeeklyAlerts(now)).toBe(2);
    expect(await sendWeeklyAlerts(now)).toBe(0);
    const mine = await mailsTo(doctor.user.email);
    const income = mine.find((m) => m.subject.startsWith("تنبيه: دخل الأسبوع"))!;
    expect(income.body).toContain("الحد: 5,000 جنيه");
    const lapsed = mine.find((m) => m.subject.startsWith("مرضى انقطعوا عن الحضور"))!;
    expect(lapsed.subject).toBe("مرضى انقطعوا عن الحضور: 1 هذا الأسبوع");
    expect(lapsed.body).toContain("إجمالي من لم يعودوا منذ 3 أشهر أو أكثر: 2");
    // the same length drives the follow-up page: at six months nobody here has lapsed yet
    expect((await followUpLists()).lapsed).toHaveLength(2);
    await setSetting("mailAlerts", { ...DEFAULTS.mailAlerts, lapsedMonths: 6, incomeFloorWeekly: 5000 });
    const six = await followUpLists();
    expect(six.months).toBe(6);
    expect(six.lapsed).toHaveLength(0);
  });

  it("no floor set, or income above it: no alert", async () => {
    const doctor = await ownerWith("income_low");
    const v = await visit((await makePatient()).patient.id, -48);
    await pay(v.b.id, 2000, 2);
    const now = new Date();
    await setSetting("weeklyDigest", dueNow(now));
    await setSetting("mailAlerts", { ...DEFAULTS.mailAlerts, lapsedMonths: 3, incomeFloorWeekly: 0 });
    expect(await sendWeeklyAlerts(now)).toBe(0);
    await setSetting("mailAlerts", { ...DEFAULTS.mailAlerts, lapsedMonths: 3, incomeFloorWeekly: 1500 });
    expect(await sendWeeklyAlerts(now)).toBe(0);
    expect(await mailsTo(doctor.user.email)).toHaveLength(0);
  });
});

describe("the suggested alerts, each off until the doctor switches it on", () => {
  it("sensitive changes: someone else changing a price is reported in the activity log's words; the doctor's own change is not", async () => {
    const doctor = await ownerWith("sensitive_change"), other = await staffActor("owner");
    const br = await branch("mohandessin");
    await savePrice(other, br.id, "regular", 2500, true);
    const [mail] = await mailsTo(doctor.user.email);
    expect(mail.subject).toBe("تغيير حساس: تغيير سعر");
    expect(mail.body).toContain(`من قام به: ${other.user.email}`);
    expect(mail.body).toContain("إلى 2500 جنيه");
    await db.delete(schema.emailOutbox);
    await savePrice(doctor, br.id, "regular", 2600, true);
    expect(await mailsTo(doctor.user.email)).toHaveLength(0);
  });

  it("money let go: a booking under its price, a courtesy visit and money handed back, each as it happens", async () => {
    const doctor = await ownerWith("money_exception"), other = await staffActor("owner");
    const s = await makeSession("mohandessin", 72);
    const cheap = await createManualBooking(other, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash", amount: 500 }, saveAs: "confirmed" });
    await createManualBooking(other, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: null, saveAs: "confirmed", complimentary: true, notes: "مجاملة: قريب الدكتور" });
    const full = await createManualBooking(other, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    let mine = await mailsTo(doctor.user.email);
    expect(mine.map((m) => m.subject.split(" — ")[0]).sort()).toEqual(["حجز بأقل من سعره", "زيارة مجاملة بلا مقابل"].sort()); // the full-price booking says nothing
    const disc = mine.find((m) => m.subject === `حجز بأقل من سعره — ${cheap.code}`)!;
    expect(disc.body).toContain("دفع: 500 جنيه");
    expect(mine.find((m) => m.subject.startsWith("زيارة مجاملة"))!.body).toContain("السبب: قريب الدكتور");
    await db.delete(schema.emailOutbox);
    await cancelByStaff(other, full.id, "طلب المريض", false, { amount: full.price, method: "نقدًا" });
    mine = await mailsTo(doctor.user.email);
    expect(mine.map((m) => m.subject)).toEqual([`مبلغ أُرجع لمريض — ${full.code}`]);
    expect(mine[0].body).toContain(`المبلغ المرتجع: ${full.price} جنيه`);
  });

  it("a patient who answers that they feel worse: the name and the date, never their words, and once", async () => {
    const doctor = await ownerWith("patient_worse");
    const { user, patient } = await makePatient();
    await visit(patient.id, -24 * 20, { accountId: user.id, seenAt: new Date() });
    const next = await visit(patient.id, 48, { accountId: user.id });
    await saveProgress(user.id, next.b.id, 4, null);
    expect(await mailsTo(doctor.user.email)).toHaveLength(0); // better: nothing to say
    await saveProgress(user.id, next.b.id, -1, "ألم شديد في الليل");
    await saveProgress(user.id, next.b.id, -1, "ألم شديد في الليل والنهار");
    const mine = await mailsTo(doctor.user.email);
    expect(mine).toHaveLength(1);
    expect(mine[0].subject).toBe("مريض قال إنه أسوأ — Patient Test Name");
    expect(mine[0].body).not.toContain("ألم شديد");
  });

  it("people waiting for a place in one period: told once, when they reach the doctor's number", async () => {
    const doctor = await ownerWith("waitlist_demand");
    const s = await makeSession("mohandessin", 72, [1, 0]);
    await joinWaitlist(s.id, "a@test.local", null, "10.0.0.1");
    await joinWaitlist(s.id, "b@test.local", null, "10.0.0.1");
    expect(await mailsTo(doctor.user.email)).toHaveLength(0);
    await joinWaitlist(s.id, "c@test.local", null, "10.0.0.1");
    await joinWaitlist(s.id, "d@test.local", null, "10.0.0.1");
    const mine = await mailsTo(doctor.user.email);
    expect(mine).toHaveLength(1);
    expect(mine[0].body).toContain("عدد المنتظرين: 3");
  });

  it("a new patient living abroad who books online is announced once; a patient in Egypt or a returning one is not", async () => {
    const doctor = await ownerWith("abroad_online");
    const online = await makeSession("online", 72);
    const mk = async (patientId: string, residenceCountry: string) =>
      (await db.insert(schema.bookings).values({ code: `AB-${++seq}-${Date.now()}`, sessionId: online.id, visitType: "regular", patientId, status: "confirmed", price: 3000, amountPaid: 3000, source: "online", residenceCountry, nationality: "EG" }).returning())[0];
    const abroad = await makePatient(), local = await makePatient();
    const first = await mk(abroad.patient.id, "SA");
    await afterBookingPlaced(first.id);
    await afterBookingPlaced(first.id, { moved: true });
    await afterBookingPlaced((await mk(local.patient.id, "EG")).id);
    await afterBookingPlaced((await mk(abroad.patient.id, "SA")).id); // their second booking
    const mine = await mailsTo(doctor.user.email);
    expect(mine).toHaveLength(1);
    expect(mine[0].subject.startsWith("مريض جديد من الخارج")).toBe(true);
    expect(mine[0].body).toContain("المريض: Patient Test Name");
  });

  it("a transfer receipt nobody reviewed in time is reported once", async () => {
    const doctor = await ownerWith("transfer_waiting");
    const s = await makeSession("mohandessin", 96);
    const [b] = await db.insert(schema.bookings).values({ code: `TW-${++seq}-${Date.now()}`, sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, status: "awaiting_transfer", price: 2000, amountPaid: 0, source: "online", receiptAt: new Date(Date.now() - 3 * 86_400_000) }).returning();
    const now = new Date();
    expect(await sendTransferWaiting(now)).toBe(1);
    expect(await sendTransferWaiting(now)).toBe(0);
    const [mail] = await mailsTo(doctor.user.email);
    expect(mail.subject).toBe(`تحويل ينتظر التأكيد — ${b.code}`);
  });

  it("a clinic period tomorrow with too few patients is reported once; a busy one and an online one are not", async () => {
    await setSetting("restCycle", { ...REST_CYCLE_DEFAULT, enabled: false });
    const doctor = await ownerWith("period_quiet");
    const quiet = await visit((await makePatient()).patient.id, 20);
    const busy = await makeSession("mohandessin", 21);
    for (let i = 0; i < 3; i++) await db.insert(schema.bookings).values({ code: `PQ-${++seq}-${Date.now()}`, sessionId: busy.id, visitType: "regular", patientId: (await makePatient()).patient.id, status: "confirmed", price: 2000, amountPaid: 2000, source: "staff" });
    await makeSession("online", 20);
    await makeSession("mohandessin", 30); // more than a day away: not yet
    const now = new Date();
    expect(await sendQuietPeriods(now)).toBe(1);
    expect(await sendQuietPeriods(now)).toBe(0);
    const [mail] = await mailsTo(doctor.user.email);
    expect(mail.subject.startsWith("فترة شبه فارغة: 1 مريض")).toBe(true);
    expect(mail.body).toContain("أقل من 3 مرضى مؤكدين");
    expect(quiet.s.id).toBeTruthy();
    // with the doctor's number at 1, only an empty period counts
    await db.delete(schema.settings).where(eq(schema.settings.key, `period_quiet_${quiet.s.id}`));
    await setSetting("mailAlerts", { ...DEFAULTS.mailAlerts, quietBelow: 1 });
    expect(await sendQuietPeriods(now)).toBe(0);
  });

  it("the end-of-day report: who came, who was absent, who was left unmarked, and the money of the day", async () => {
    const doctor = await ownerWith("day_end");
    const s = await makeSession("mohandessin", -5); // ended three hours ago
    const add = async (extra: Partial<typeof schema.bookings.$inferInsert>) =>
      (await db.insert(schema.bookings).values({ code: `DE-${++seq}-${Date.now()}`, sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, status: "confirmed", price: 2000, amountPaid: 2000, source: "staff", ...extra }).returning())[0];
    const came = await add({ seenAt: new Date() });
    await add({ noShowAt: new Date() });
    await add({ visitType: "urgent" });
    await db.insert(schema.payments).values({ bookingId: came.id, provider: "manual", channel: "manual", method: "cash", amount: 2000, status: "succeeded", processedAt: s.startsAt });
    const now = new Date();
    expect(await sendDayEnd(new Date(s.endsAt.getTime() + 10 * 60_000))).toBe(0); // ten minutes after the last period: too early
    expect(await sendDayEnd(now)).toBe(1);
    expect(await sendDayEnd(now)).toBe(0);
    const [mail] = await mailsTo(doctor.user.email);
    expect(mail.subject).toBe("نهاية اليوم: 2 مريض — 2,000 جنيه");
    expect(mail.body).toContain("• حضر: 1");
    expect(mail.body).toContain("• غائب: 1");
    expect(mail.body).toContain("• لم تُسجَّل حالتهم: 1");
    expect(mail.body).toContain("• عادي: 1 — مستعجل: 1");
  });
});

describe("the doctor lets a team member switch an e-mail on", () => {
  const fresh = async (id: string) => (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0];
  const offered = async (u: Awaited<ReturnType<typeof staffActor>>) => { const row = await fresh(u.id); return emailChoices(row.emailPrefs, false, (p) => u.perms.has(p as never), false, row.emailAccess); };

  it("an allowed kind appears for that person switched off, and reaches them only once they switch it on", async () => {
    const doctor = await ownerWith("period_quiet"), yara = await staffActor("booking_staff"), jana = await staffActor("confirmation_staff");
    expect((await offered(yara)).some((c) => c.key === "period_quiet")).toBe(false);
    await setEmailAccess(doctor, yara.id, "period_quiet", true);
    expect((await offered(yara)).find((c) => c.key === "period_quiet")).toMatchObject({ on: false, allowedByOwner: true });
    expect((await offered(jana)).some((c) => c.key === "period_quiet")).toBe(false); // nobody else gains it
    expect(await staffRecipients("period_quiet")).toEqual([doctor.user.email]);
    await db.update(schema.users).set({ emailPrefs: { period_quiet: true } }).where(eq(schema.users.id, yara.id));
    expect((await staffRecipients("period_quiet")).sort()).toEqual([doctor.user.email, yara.user.email].sort());
    // the doctor's own page lists her, with what she was allowed and what she switched on
    const row = (await emailAccessList(doctor)).find((p) => p.id === yara.id)!;
    expect(row.kinds.find((k) => k.key === "period_quiet")).toEqual({ key: "period_quiet", allowed: true, on: true });
    // taking the offer back stops the e-mail even though her own switch is still on
    await setEmailAccess(doctor, yara.id, "period_quiet", false);
    expect(await staffRecipients("period_quiet")).toEqual([doctor.user.email]);
    expect((await offered(yara)).some((c) => c.key === "period_quiet")).toBe(false);
  });

  it("only the owner may allow, never the weekly backup, never to another owner, and not what the job already gives", async () => {
    const doctor = await staffActor("owner"), second = await staffActor("owner"), yara = await staffActor("booking_staff"), jana = await staffActor("confirmation_staff");
    await expect(setEmailAccess(yara, jana.id, "day_end", true)).rejects.toMatchObject({ code: "owner_only" });
    await expect(setEmailAccess(doctor, yara.id, "weekly_backup", true)).rejects.toMatchObject({ code: "invalid_input" });
    await expect(setEmailAccess(doctor, second.id, "day_end", true)).rejects.toMatchObject({ code: "invalid_input" });
    await expect(setEmailAccess(doctor, yara.id, "new_booking", true)).rejects.toMatchObject({ code: "invalid_input" }); // already hers by her job
    await expect(setEmailAccess(doctor, yara.id, "no_such_kind", true)).rejects.toMatchObject({ code: "invalid_input" });
    expect(grantable((p) => yara.perms.has(p as never)).some((k) => k.key === "weekly_backup")).toBe(false);
    // a kind tied to another job's work may be handed over too
    await setEmailAccess(doctor, jana.id, "new_booking", true);
    expect((await fresh(jana.id)).emailAccess).toEqual(["new_booking"]);
    expect((await emailAccessList(doctor)).map((p) => p.id).sort()).toEqual([yara.id, jana.id].sort()); // owners are not listed
  });

  it("a new patient added by the team: the name and who added it, not the phone, and not to the person who added it", async () => {
    const doctor = await ownerWith("patient_added"), yara = await staffActor("booking_staff");
    const { patient } = await makePatient();
    expect(await alertPatientAdded(yara.id, patient)).toBe(1);
    const [m] = await mailsTo(doctor.user.email);
    expect(m.subject).toContain(patient.fullName);
    expect(m.body).toContain(yara.user.name || yara.user.email);
    expect(m.body).not.toContain(patient.phone);
    expect(await alertPatientAdded(doctor.id, patient)).toBe(0); // the doctor adding a patient tells nobody
  });
});
