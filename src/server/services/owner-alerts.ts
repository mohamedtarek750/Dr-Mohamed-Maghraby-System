import { eq, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { sendEmail } from "../providers/email";
import { staffRecipients } from "../auth/core";
import { env } from "../lib/env";
import { fmtDate, fmtTime12 } from "../lib/time";
import type { StaffEmailKind } from "../lib/staff-emails";

/**
 * Optional alerts to the doctor (owner accounts) about what others did or what just happened: a schedule change, a new
 * team member, a booking recorded by reception, a period or a day filling up. Each is off until an owner switches it
 * on in the e-mail page. An alert never goes to the person who did the action, and a failure here never stops the
 * action itself: every caller ignores the result.
 */
const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
export const dayName = (weekday: number) => DAYS[weekday] ?? "";
export const span = (start: string, end: string) => `${fmtTime12(start, "ar")} – ${fmtTime12(end, "ar")}`;
export const places = (regular: number, urgent: number) => `${regular} عادي، ${urgent} مستعجل`;

async function who(actorId: string | null | undefined) {
  if (!actorId) return { name: "النظام", email: "" };
  const [u] = await db.select({ name: schema.users.name, email: schema.users.email }).from(schema.users).where(eq(schema.users.id, actorId));
  return { name: u?.name || u?.email || "غير معروف", email: u?.email ?? "" };
}
async function branchName(branchId: string) {
  const [b] = await db.select({ nameAr: schema.branches.nameAr }).from(schema.branches).where(eq(schema.branches.id, branchId));
  return b?.nameAr ?? "";
}
/** Owners who switched `kind` on, without the person who did the action. */
async function listeners(kind: StaffEmailKind, actorEmail = "") {
  return (await staffRecipients(kind)).filter((e) => e !== actorEmail);
}
async function tell(to: string[], subject: string, title: string, rows: [string, string | number | null | undefined][], link: [string, string]) {
  const body = rows.filter(([, v]) => v != null && v !== "").map(([k, v]) => `${k}: ${v}`);
  const text = `${title}\n\n${body.join("\n")}\n\n${link[0]}: ${env.appUrl()}${link[1]}`;
  for (const e of to) await sendEmail({ to: e, subject, text });
  return to.length;
}

/** Someone changed the schedule or the number of places: what it was, what it is now, and who did it. */
export async function alertScheduleChange(actorId: string | null | undefined, c: { what: string; branchId: string; day?: string; was?: string; now?: string; placesWas?: string; placesNow?: string; moved?: number; note?: string }) {
  try {
    const actor = await who(actorId);
    const to = await listeners("schedule_change", actor.email);
    if (!to.length) return 0;
    const branch = await branchName(c.branchId);
    return await tell(to, `تغيير في المواعيد: ${c.what} — ${branch}`, c.what, [
      ["من قام به", actor.name], ["المكان", branch], ["اليوم", c.day], ["كان", c.was], ["صار", c.now],
      ["الأماكن قبل", c.placesWas], ["الأماكن الآن", c.placesNow], ["مرضى نُقلوا معها", c.moved || null], ["ملاحظة", c.note],
    ], ["صفحة «مواعيد العمل»", "/dashboard/schedule"]);
  } catch (e) { console.error("[owner alert] schedule change", e instanceof Error ? e.message : e); return 0; }
}

/** Someone invited a new member to the dashboard. */
export async function alertStaffAdded(actorId: string, added: { name: string; email: string; roleId: string }) {
  try {
    const actor = await who(actorId);
    const to = await listeners("staff_added", actor.email);
    if (!to.length) return 0;
    const [role] = await db.select({ nameAr: schema.roles.nameAr }).from(schema.roles).where(eq(schema.roles.id, added.roleId));
    return await tell(to, `إضافة شخص إلى الفريق: ${added.name || added.email}`, "أُضيف شخص جديد إلى لوحة التحكم", [
      ["من أضافه", actor.name], ["الاسم", added.name], ["البريد", added.email], ["الوظيفة", role?.nameAr],
      ["ملاحظة", "وصلته دعوة بالبريد، ولا يدخل إلا بعد أن يختار كلمة المرور."],
    ], ["صفحة الموظفين والصلاحيات", "/dashboard/users"]);
  } catch (e) { console.error("[owner alert] staff added", e instanceof Error ? e.message : e); return 0; }
}

/** A team member created a new patient record from the dashboard: the name and who added it (never the phone). */
export async function alertPatientAdded(actorId: string, patient: { id: string; fullName: string }) {
  try {
    const actor = await who(actorId);
    const to = await listeners("patient_added", actor.email);
    if (!to.length) return 0;
    return await tell(to, `مريض جديد: ${patient.fullName}`, "أُضيف مريض جديد إلى النظام", [
      ["من أضافه", actor.name], ["اسم المريض", patient.fullName],
    ], ["ملف المريض", `/dashboard/patients/${patient.id}`]);
  } catch (e) { console.error("[owner alert] patient added", e instanceof Error ? e.message : e); return 0; }
}

async function bookingRow(bookingId: string) {
  const [row] = await db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(eq(schema.bookings.id, bookingId));
  return row;
}

/** A sensitive change someone made (the list is in lib/audit.ts): what it was, in the activity log's own words. */
export async function alertSensitive(actorId: string | null, entry: { action: string; entity?: string | null; entityId?: string | null; data?: Record<string, unknown> | null }) {
  try {
    if (!actorId) return 0;
    const actor = await who(actorId);
    const to = await listeners("sensitive_change", actor.email);
    if (!to.length) return 0;
    const { describeEntry } = await import("./activity");
    const d = await describeEntry(entry, "ar");
    return await tell(to, `تغيير حساس: ${d.action}`, d.action, [["من قام به", actor.name], ["التفاصيل", d.detail]], ["سجل العمليات", "/dashboard/audit"]);
  } catch (e) { console.error("[owner alert] sensitive change", e instanceof Error ? e.message : e); return 0; }
}

/** Money let go by someone other than the doctor: a booking under its price, a courtesy visit, or money handed back. */
export async function alertMoneyException(actorId: string, bookingId: string, what: "discount" | "courtesy" | "refund", extra: { amount?: number; method?: string | null } = {}) {
  try {
    const actor = await who(actorId);
    const to = await listeners("money_exception", actor.email);
    if (!to.length) return 0;
    const row = await bookingRow(bookingId);
    if (!row) return 0;
    const { b, s, br, p } = row;
    const title = what === "discount" ? "حجز بأقل من سعره" : what === "courtesy" ? "زيارة مجاملة بلا مقابل" : "مبلغ أُرجع لمريض";
    const reason = what === "courtesy" && /^مجاملة: /.test(b.internalNotes ?? "") ? (b.internalNotes ?? "").split("\n")[0].slice(8) : "";
    return await tell(to, `${title} — ${b.code}`, title, [
      ["من سجّله", actor.name], ["رقم الحجز", b.code], ["المريض", p.fullName], ["المكان", br.nameAr], ["الموعد", fmtDate(s.date, "ar")],
      ["السعر", what === "discount" ? `${b.price} جنيه` : null], ["دفع", what === "discount" ? `${b.amountPaid} جنيه` : null], ["الخصم", what === "discount" ? `${b.price - b.amountPaid} جنيه` : null],
      ["السبب", reason], ["المبلغ المرتجع", what === "refund" ? `${extra.amount ?? 0} جنيه` : null], ["طريقة الإرجاع", what === "refund" ? extra.method : null],
    ], ["فتح الحجز", `/dashboard/bookings/${b.id}`]);
  } catch (e) { console.error("[owner alert] money", e instanceof Error ? e.message : e); return 0; }
}

/** A patient answered, before a follow-up visit, that they feel worse. Only the name and the date go by e-mail. */
export async function alertPatientWorse(bookingId: string) {
  try {
    const to = await staffRecipients("patient_worse");
    if (!to.length) return 0;
    const row = await bookingRow(bookingId);
    if (!row) return 0;
    const { b, s, br, p } = row;
    return await tell(to, `مريض قال إنه أسوأ — ${p.fullName}`, "مريض أجاب بأن حالته أسوأ من الزيارة السابقة", [
      ["المريض", p.fullName], ["زيارة المتابعة", `${fmtDate(s.date, "ar")} — ${br.nameAr}`], ["رقم الحجز", b.code],
      ["ملاحظة", b.progressNote ? "كتب المريض تعليقًا تجده في ملفه." : null],
    ], ["ملف المريض", `/dashboard/patients/${p.id}`]);
  } catch (e) { console.error("[owner alert] patient worse", e instanceof Error ? e.message : e); return 0; }
}

/** Enough people asked to be told of a free place in one full period: said once per period. */
export async function alertWaitlist(sessionId: string) {
  try {
    const to = await staffRecipients("waitlist_demand");
    if (!to.length) return 0;
    const { getSetting } = await import("./settings");
    const least = Math.max(1, (await getSetting("mailAlerts")).waitlistAtLeast);
    const [n] = (await db.execute(sql`select count(*)::int as n from waitlist where session_id = ${sessionId} and notified_at is null`)) as unknown as { n: number }[];
    if (Number(n?.n ?? 0) < least) return 0;
    const [s] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId));
    if (!s || !(await claim(`waitlist_${s.id}`))) return 0;
    const branch = await branchName(s.branchId);
    return await tell(to, `${n.n} ينتظرون مكانًا — ${branch}، ${fmtDate(s.date, "ar")}`, "مرضى ينتظرون مكانًا في فترة ممتلئة", [
      ["المكان", branch], ["اليوم", fmtDate(s.date, "ar")], ["الفترة", span(s.startTime, s.endTime)], ["عدد المنتظرين", n.n],
      ["ملاحظة", "يمكنك إضافة فترة لهذا اليوم أو زيادة عدد الأماكن من صفحة «مواعيد العمل»، وسيصلهم بريد فور توفر مكان."],
    ], ["صفحة «مواعيد العمل»", "/dashboard/schedule"]);
  } catch (e) { console.error("[owner alert] waitlist", e instanceof Error ? e.message : e); return 0; }
}

/** The first confirmed online booking of a patient who lives outside Egypt. */
async function alertAbroad(bookingId: string) {
  const to = await staffRecipients("abroad_online");
  if (!to.length) return 0;
  const row = await bookingRow(bookingId);
  if (!row) return 0;
  const { b, s, br, p } = row;
  if (!br.isOnline || !b.residenceCountry || b.residenceCountry === "EG") return 0;
  const [before] = (await db.execute(sql`select count(*)::int as n from bookings where patient_id = ${b.patientId} and id <> ${b.id} and status = 'confirmed'`)) as unknown as { n: number }[];
  if (Number(before?.n ?? 0) > 0 || !(await claim(`abroad_${b.id}`))) return 0;
  const { countryName } = await import("@/lib/countries");
  return tell(to, `مريض جديد من الخارج — ${countryName(b.residenceCountry, "ar")}`, "مريض جديد من الخارج حجز استشارة أونلاين", [
    ["المريض", p.fullName], ["بلد الإقامة", countryName(b.residenceCountry, "ar")], ["الجنسية", b.nationality ? countryName(b.nationality, "ar") : null],
    ["الموعد", fmtDate(s.date, "ar")], ["نوع الكشف", b.visitType === "urgent" ? "مستعجل" : "عادي"], ["المبلغ", `${b.amountPaid} جنيه`], ["رقم الحجز", b.code],
  ], ["فتح الحجز", `/dashboard/bookings/${b.id}`]);
}

/** A booking a team member recorded from the dashboard. */
async function alertReceptionBooking(bookingId: string, actorId: string) {
  const actor = await who(actorId);
  const to = await listeners("reception_booking", actor.email);
  if (!to.length) return 0;
  const row = await bookingRow(bookingId);
  if (!row) return 0;
  const { b, s, br, p } = row;
  const paid = b.complimentary ? "مجاملة بلا مقابل" : b.status === "confirmed" ? `دفع ${b.amountPaid} جنيه${b.amountPaid < b.price ? ` من ${b.price}` : ""}` : `ينتظر التحويل (${b.price} جنيه)`;
  return tell(to, `حجز سجّله الاستقبال — ${b.code}`, "حجز جديد سجّله أحد أفراد الفريق", [
    ["من سجّله", actor.name], ["رقم الحجز", b.code], ["المريض", p.fullName], ["المكان", br.nameAr],
    ["الموعد", `${fmtDate(s.date, "ar")}${br.isOnline ? "" : ` — ${span(s.startTime, s.endTime)}`}`],
    ["نوع الكشف", b.visitType === "urgent" ? "مستعجل" : b.visitType === "emergency" ? "طوارئ" : "عادي"], ["المبلغ", paid],
  ], ["فتح الحجز", `/dashboard/bookings/${b.id}`]);
}

/** Once-only marker in the settings table (the daily job prunes old ones). */
async function claim(key: string) {
  const [row] = await db.insert(schema.settings).values({ key, value: { at: new Date().toISOString() } }).onConflictDoNothing().returning();
  return !!row;
}

/** Confirmed bookings against places, for the open periods of one branch on one date. */
async function fillOf(branchId: string, date: string) {
  return (await db.execute(sql`
    select s.id, s.start_time, s.end_time, (s.capacity_regular + s.capacity_urgent)::int as places,
      (select count(*)::int from bookings b where b.session_id = s.id and b.status = 'confirmed' and b.visit_type in ('regular', 'urgent')) as booked
    from sessions s where s.branch_id = ${branchId} and s.date = ${date} and s.status = 'open' order by s.start_time`)) as unknown as { id: string; start_time: string; end_time: string; places: number; booked: number }[];
}

/** After a booking took a place: tell the doctor once when its period is full, and once when the whole day at that branch is. */
async function alertIfFull(sessionId: string) {
  const [periodTo, dayTo] = [await staffRecipients("period_full"), await staffRecipients("day_full")];
  if (!periodTo.length && !dayTo.length) return 0;
  const [s] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId));
  if (!s || s.status !== "open") return 0;
  const day = await fillOf(s.branchId, s.date);
  const mine = day.find((x) => x.id === s.id);
  if (!mine || Number(mine.places) < 1 || Number(mine.booked) < Number(mine.places)) return 0;
  const branch = await branchName(s.branchId);
  let sent = 0;
  if (periodTo.length && (await claim(`period_full_${s.id}`))) {
    sent += await tell(periodTo, `اكتملت فترة — ${branch}، ${fmtDate(s.date, "ar")}`, "اكتملت كل أماكن هذه الفترة", [
      ["المكان", branch], ["اليوم", fmtDate(s.date, "ar")], ["الفترة", span(s.startTime, s.endTime)], ["الحجوزات المؤكدة", `${mine.booked} من ${mine.places}`],
    ], ["صفحة «مواعيد العمل»", "/dashboard/schedule"]);
  }
  if (dayTo.length && day.every((x) => Number(x.places) > 0 && Number(x.booked) >= Number(x.places)) && (await claim(`day_full_${s.branchId}_${s.date}`))) {
    sent += await tell(dayTo, `اكتمل يوم — ${branch}، ${fmtDate(s.date, "ar")}`, "اكتملت كل فترات هذا اليوم", [
      ["المكان", branch], ["اليوم", fmtDate(s.date, "ar")], ["عدد الفترات", day.length],
      ["الحجوزات المؤكدة", `${day.reduce((n, x) => n + Number(x.booked), 0)} من ${day.reduce((n, x) => n + Number(x.places), 0)}`],
    ], ["صفحة «مواعيد العمل»", "/dashboard/schedule"]);
  }
  return sent;
}

/**
 * Call after a booking was confirmed or moved into a period. `byStaff` is the team member who recorded it from the
 * dashboard (none for a booking the patient made on the site, which has its own alert); `moved`: an existing booking
 * that changed period, which is not a new booking.
 */
export async function afterBookingPlaced(bookingId: string, opts: { byStaff?: string; moved?: boolean } = {}) {
  try {
    if (opts.byStaff) await alertReceptionBooking(bookingId, opts.byStaff);
    const [b] = await db.select({ sessionId: schema.bookings.sessionId, status: schema.bookings.status, price: schema.bookings.price, amountPaid: schema.bookings.amountPaid, complimentary: schema.bookings.complimentary })
      .from(schema.bookings).where(eq(schema.bookings.id, bookingId));
    if (b?.status === "confirmed" && opts.byStaff && (b.complimentary || b.amountPaid < b.price)) await alertMoneyException(opts.byStaff, bookingId, b.complimentary ? "courtesy" : "discount");
    if (b?.status === "confirmed" && !opts.moved) await alertAbroad(bookingId);
    if (b?.status === "confirmed") await alertIfFull(b.sessionId);
  } catch (e) { console.error("[owner alert] booking", e instanceof Error ? e.message : e); }
}
