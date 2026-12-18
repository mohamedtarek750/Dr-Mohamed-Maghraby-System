import { FOLLOW_UP_SQL } from "./bookings";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { sendEmail } from "../providers/email";
import { staffRecipients } from "../auth/core";
import { env } from "../lib/env";
import { addDays, cairoDate, cairoTime, cairoToUtc, fmtDate, weekdayOf } from "../lib/time";
import { csvCell } from "@/lib/csv";
import { R, reportHtml, type Change, type Tile } from "../providers/report-html";
import type { DigestSection } from "./settings";

const egp = (n: number) => `${n.toLocaleString("en-US")} جنيه`;
const t12 = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`; };

/* ---------------- Daily summary ---------------- */

type DayPeriod = { id: string; start_time: string; end_time: string; name_ar: string; is_online: boolean; regular: number; urgent: number; emergency: number; follow_ups: number; first_visits: number };
type DayPatient = { session_id: string; holder: boolean; name_ar: string; is_online: boolean; start_time: string; visit_type: string; is_follow_up: boolean; appointment_time: string | null; call_by_phone: boolean; full_name: string };
const visitWord = (t: string) => (t === "urgent" ? "مستعجل" : t === "emergency" ? "طوارئ" : "عادي");
const patientExtra = (r: DayPatient) => [r.is_online && r.appointment_time ? `الساعة ${t12(r.appointment_time)}` : "", r.call_by_phone ? "مكالمة هاتفية" : ""].filter(Boolean).join("، ");
/** "Good morning" before noon, "good evening" after it: the doctor chooses the hour the summary arrives. */
const greeting = (now: Date = new Date()) => (Number(cairoTime(now).slice(0, 2)) < 12 ? "صباح الخير يا دكتور" : "مساء الخير يا دكتور");

/** One day's open periods with their counts, and its confirmed patients by name. */
async function dayData(date: string) {
  const periods = (await db.execute(sql`
    select s.id, s.start_time, s.end_time, br.name_ar, br.is_online,
      count(b.id) filter (where b.visit_type = 'regular')::int as regular,
      count(b.id) filter (where b.visit_type = 'urgent')::int as urgent,
      count(b.id) filter (where b.visit_type = 'emergency')::int as emergency,
      count(b.id) filter (where ${FOLLOW_UP_SQL("b")})::int as follow_ups,
      count(b.id) filter (where b.id is not null and not ${FOLLOW_UP_SQL("b")})::int as first_visits
    from sessions s join branches br on br.id = s.branch_id
    left join bookings b on b.session_id = s.id and b.status = 'confirmed'
    where s.date = ${date} and s.status = 'open'
    group by s.id, s.start_time, s.end_time, br.name_ar, br.is_online, br.name_ar
    order by br.name_ar, s.start_time`)) as unknown as DayPeriod[];
  const patients = (await db.execute(sql`select s.id as session_id, s.status = 'emergency' as holder, br.name_ar, br.is_online, s.start_time, b.visit_type, ${FOLLOW_UP_SQL("b")} as is_follow_up, b.appointment_time, b.call_by_phone, p.full_name
    from bookings b join sessions s on s.id = b.session_id join branches br on br.id = s.branch_id join patient_profiles p on p.id = b.patient_id
    where s.date = ${date} and b.status = 'confirmed' and s.status in ('open', 'emergency')
    order by br.name_ar, s.start_time, b.appointment_time nulls last, b.visit_type, p.full_name`)) as unknown as DayPatient[];
  // emergencies sit on a hidden holder row (not a period): counted apart so the total matches the names
  const emergencies = patients.filter((p) => p.holder).length;
  const total = periods.reduce((n, r) => n + Number(r.regular) + Number(r.urgent) + Number(r.emergency), 0) + emergencies;
  return { periods, patients, emergencies, total };
}

/** What was recorded the day before `date` that the doctor wants to hear about: discounts, courtesy visits, refunds. */
async function yesterdayData(date: string) {
  // bookings recorded yesterday at less than their price (staff changed the amount)
  const disc = (await db.execute(sql`select b.code, p.full_name, b.price, b.amount_paid, coalesce(u.name, '') as by_name
    from bookings b join patient_profiles p on p.id = b.patient_id left join users u on u.id = b.created_by
    where b.status = 'confirmed' and b.amount_paid < b.price and b.source = 'staff'
      and (b.confirmed_at at time zone 'Africa/Cairo')::date = (${date}::date - 1) order by b.confirmed_at`)) as unknown as { code: string; full_name: string; price: number; amount_paid: number; by_name: string }[];
  // courtesy visits recorded yesterday: no money, listed so the doctor knows who was let in free and by whom
  const comps = (await db.execute(sql`select b.code, p.full_name, coalesce(b.internal_notes, '') as note, coalesce(u.name, '') as by_name
    from audit_log a join bookings b on b.id::text = a.entity_id join patient_profiles p on p.id = b.patient_id left join users u on u.id = a.actor_id
    where a.action = 'booking.complimentary' and (a.data->>'on')::boolean and b.complimentary
      and (a.created_at at time zone 'Africa/Cairo')::date = (${date}::date - 1) order by a.created_at`)) as unknown as { code: string; full_name: string; note: string; by_name: string }[];
  const rets = (await db.execute(sql`select b.code, p.full_name, r.amount, r.method, coalesce(u.name, '') as by_name
    from refunds r join bookings b on b.id = r.booking_id join patient_profiles p on p.id = b.patient_id left join users u on u.id = r.approved_by
    where r.status = 'sent' and (r.sent_at at time zone 'Africa/Cairo')::date = (${date}::date - 1) order by r.sent_at`)) as unknown as { code: string; full_name: string; amount: number; method: string | null; by_name: string }[];
  return { disc, comps, rets };
}
const compReason = (note: string) => (/^مجاملة: /.test(note) ? note.split("\n")[0].slice(8) : "");

/** One period as a card: its place and time, then its patients in a table. */
function periodCard(p: DayPeriod, patients: DayPatient[]) {
  const mine = patients.filter((x) => x.session_id === p.id);
  const n = Number(p.regular) + Number(p.urgent) + Number(p.emergency);
  const sub = `${p.is_online ? "استشارة أونلاين" : `${t12(p.start_time)} – ${t12(p.end_time)}`} · ${n} مريض${n ? ` (${p.first_visits} كشف أول، ${p.follow_ups} متابعة)` : ""}`;
  // the note column (the hour of an online consultation, a phone call) only when some patient has one
  const noted = mine.some((x) => patientExtra(x));
  return R.card(p.name_ar, sub, mine.length
    ? R.table(["المريض", "النوع", "الزيارة", ...(noted ? ["ملاحظة"] : [])], mine.map((x) => [x.full_name, visitWord(x.visit_type), x.is_follow_up ? "متابعة" : "كشف أول", ...(noted ? [patientExtra(x) || "—"] : [])]))
    : R.note("لا يوجد مرضى في هذه الفترة حتى الآن."));
}

/**
 * The daily e-mail to the doctor (owner accounts): today's periods, how many are booked, first visits vs follow-ups,
 * each patient by name, and what was recorded the day before (discounts, courtesy visits, refunds).
 * Not sent on a day off (no periods and no patients) unless something was recorded the day before.
 */
export async function sendMorningDigest(date: string, now: Date = new Date()) {
  const owners = (await staffRecipients("morning_digest")).map((email) => ({ email }));
  if (!owners.length) return 0;
  const { periods: rows, patients: pts, emergencies, total } = await dayData(date);
  const periodLines = rows.length
    ? rows.map((r) => `• ${r.name_ar}${r.is_online ? "" : ` (${t12(r.start_time)} – ${t12(r.end_time)})`}: ${Number(r.regular) + Number(r.urgent)} مريض — ${r.first_visits} كشف أول و${r.follow_ups} متابعة${Number(r.urgent) ? `، منهم ${r.urgent} مستعجل` : ""}${Number(r.emergency) ? `، و${r.emergency} طوارئ` : ""}`)
    : ["لا توجد فترات عمل اليوم."];
  const lines = emergencies ? [...periodLines, `• حالات طوارئ: ${emergencies}`] : periodLines;
  const groups = new Map<string, string[]>();
  for (const r of pts) {
    const k = r.is_online ? `${r.name_ar}` : `${r.name_ar} — ${t12(r.start_time)}`;
    const extra = [r.is_follow_up ? "متابعة" : "كشف أول", patientExtra(r)].filter(Boolean).join("، ");
    groups.set(k, [...(groups.get(k) ?? []), `   - ${r.full_name} (${visitWord(r.visit_type)}، ${extra})`]);
  }
  const namesText = pts.length ? `\n\nأسماء المرضى:\n${[...groups].map(([k, v]) => `${k}:\n${v.join("\n")}`).join("\n\n")}` : "";
  const { disc, comps, rets } = await yesterdayData(date);
  const discTotal = disc.reduce((n, d) => n + Number(d.price) - Number(d.amount_paid), 0), retTotal = rets.reduce((n, r) => n + Number(r.amount), 0);
  const discText = disc.length
    ? `\n\nحجوزات بخصم أمس: ${disc.length} — إجمالي الخصم ${discTotal} جنيه\n${disc.map((d) => `• ${d.code} — ${d.full_name}: دفع ${d.amount_paid} من ${d.price}${d.by_name ? ` (سجّلها ${d.by_name})` : ""}`).join("\n")}`
    : "";
  const compText = comps.length
    ? `\n\nمجاملات سُجّلت أمس (بدون مقابل، غير محسوبة في الإيراد): ${comps.length}\n${comps.map((c) => `• ${c.code} — ${c.full_name}${c.by_name ? ` (سجّلها ${c.by_name})` : ""}${compReason(c.note) ? ` — ${compReason(c.note)}` : ""}`).join("\n")}`
    : "";
  const retText = rets.length
    ? `\n\nمبالغ أُرجعت للمرضى أمس: ${rets.length} — الإجمالي ${retTotal} جنيه\n${rets.map((r) => `• ${r.code} — ${r.full_name}: ${r.amount} جنيه${r.method ? ` (${r.method})` : ""}${r.by_name ? ` — ${r.by_name}` : ""}`).join("\n")}`
    : "";
  // a day with no periods, no patients and nothing recorded yesterday (the weekly days off, a rest week): no e-mail
  const dayOff = !rows.length && !total;
  if (dayOff && !disc.length && !comps.length && !rets.length) return 0;
  const hello = greeting(now);
  const text = `${hello}،\n\nملخص يوم ${fmtDate(date, "ar")}:\nإجمالي المرضى المؤكدين: ${total}\n\n${lines.join("\n")}${namesText}${discText}${compText}${retText}\n\nالتفاصيل: ${env.appUrl()}/dashboard`;
  const subject = dayOff ? "لا فترات عمل اليوم — ما سُجّل أمس" : `ملخص اليوم: ${total} مريض`;
  const first = rows.reduce((n, r) => n + Number(r.first_visits), 0), follow = rows.reduce((n, r) => n + Number(r.follow_ups), 0);
  const html = reportHtml(subject, [
    R.title(hello, `ملخص يوم ${fmtDate(date, "ar")}`),
    dayOff ? R.text("لا توجد فترات عمل اليوم.") : R.tiles([
      { label: "المرضى المؤكدون اليوم", value: String(total), unit: "مريض" },
      { label: "كشف أول", value: String(first), unit: "مريض", note: `متابعة: ${follow}` },
    ]),
    !dayOff && R.section("فترات اليوم"),
    ...rows.map((p) => periodCard(p, pts)),
    emergencies > 0 && R.card("حالات طوارئ", `${emergencies} حالة`, R.table(["المريض", "الزيارة"], pts.filter((x) => x.holder).map((x) => [x.full_name, x.is_follow_up ? "متابعة" : "كشف أول"]))),
    disc.length > 0 && R.section(`حجوزات بخصم أمس — إجمالي الخصم ${egp(discTotal)}`),
    R.table(["المريض", "دفع", "السعر", "سجّلها"], disc.map((d) => [`${d.full_name} (${d.code})`, egp(Number(d.amount_paid)), egp(Number(d.price)), d.by_name || "—"])),
    comps.length > 0 && R.section("مجاملات سُجّلت أمس (بدون مقابل)"),
    R.table(["المريض", "السبب", "سجّلها"], comps.map((c) => [`${c.full_name} (${c.code})`, compReason(c.note) || "—", c.by_name || "—"])),
    rets.length > 0 && R.section(`مبالغ أُرجعت للمرضى أمس — الإجمالي ${egp(retTotal)}`),
    R.table(["المريض", "المبلغ", "الطريقة", "أرجعها"], rets.map((r) => [`${r.full_name} (${r.code})`, egp(Number(r.amount)), r.method || "—", r.by_name || "—"])),
    R.button("فتح لوحة التحكم", `${env.appUrl()}/dashboard`),
  ]);
  for (const o of owners) await sendEmail({ to: o.email, subject, text, html });
  return owners.length;
}

/** Claims a once-only marker in the settings table (the first caller wins; the daily job prunes old ones). */
async function claim(key: string, value: Record<string, unknown>) {
  const [row] = await db.insert(schema.settings).values({ key, value }).onConflictDoNothing().returning();
  return !!row;
}

/**
 * The whole-day summary at the hour the doctor chose (Cairo time). Called every hour and by the daily job: the first
 * call at or after that hour sends it, once a day, and never more than five hours late.
 */
export async function sendDailyDigestIfDue(now: Date = new Date()) {
  const { getSetting } = await import("./settings");
  const cfg = await getSetting("dailyDigest");
  if (!cfg.wholeDay) return 0;
  const today = cairoDate(now), hour = Number(cairoTime(now).slice(0, 2));
  if (hour < cfg.hour || hour > cfg.hour + 5) return 0;
  if (!(await claim(`daily_digest_${today}`, { at: now.toISOString() }))) return 0;
  return sendMorningDigest(today, now);
}

/**
 * One e-mail before each period, for the doctor who chose that form: sent by the hourly job once a period starts
 * within the chosen number of hours. A period with no confirmed patient sends nothing.
 */
export async function sendPeriodDigests(now: Date = new Date()) {
  const { getSetting } = await import("./settings");
  const cfg = await getSetting("dailyDigest");
  if (!cfg.perPeriod) return 0;
  const to = await staffRecipients("morning_digest");
  if (!to.length) return 0;
  const today = cairoDate(now);
  const until = new Date(now.getTime() + Math.max(1, cfg.leadHours) * 3600_000);
  const soon = await db.select({ id: schema.sessions.id }).from(schema.sessions)
    .where(and(eq(schema.sessions.date, today), eq(schema.sessions.status, "open"), sql`${schema.sessions.startsAt} > ${now.toISOString()}::timestamptz and ${schema.sessions.startsAt} <= ${until.toISOString()}::timestamptz`));
  if (!soon.length) return 0;
  const { periods, patients } = await dayData(today);
  let sent = 0;
  for (const s of soon) {
    const p = periods.find((x) => x.id === s.id);
    const mine = patients.filter((x) => x.session_id === s.id);
    if (!p || !mine.length) continue;
    if (!(await claim(`period_digest_${s.id}`, { at: now.toISOString() }))) continue;
    const when = p.is_online ? "استشارة أونلاين" : `${t12(p.start_time)} – ${t12(p.end_time)}`;
    const subject = `فترة ${t12(p.start_time)} — ${p.name_ar}: ${mine.length} مريض`;
    const text = `${p.name_ar} — ${when}\n${fmtDate(today, "ar")}\n\nالمرضى: ${mine.length}\n${mine.map((x) => `• ${x.full_name} (${visitWord(x.visit_type)}، ${[x.is_follow_up ? "متابعة" : "كشف أول", patientExtra(x)].filter(Boolean).join("، ")})`).join("\n")}\n\nعيادة اليوم: ${env.appUrl()}/dashboard`;
    const html = reportHtml(subject, [R.title("الفترة القادمة", fmtDate(today, "ar")), periodCard(p, patients), R.button("فتح عيادة اليوم", `${env.appUrl()}/dashboard`)]);
    for (const e of to) await sendEmail({ to: e, subject, text, html });
    sent += to.length;
  }
  return sent;
}

/* ---------------- Timed alerts the doctor may switch on ---------------- */

/**
 * End-of-day report, once the day's last period has been over for half an hour (the hourly job; the next morning's
 * daily job catches a day the hourly job missed): who came, who was absent, who was left unmarked, and the money
 * actually received and returned that day. A day with no patients and no money sends nothing.
 */
export async function sendDayEnd(now: Date = new Date()) {
  const to = await staffRecipients("day_end");
  if (!to.length) return 0;
  let sent = 0;
  for (const date of [addDays(cairoDate(now), -1), cairoDate(now)]) {
    const [last] = (await db.execute(sql`select max(ends_at) as at from sessions where date = ${date} and status = 'open'`)) as unknown as { at: string | Date | null }[];
    const start = cairoToUtc(date, "00:00").toISOString(), end = cairoToUtc(addDays(date, 1), "00:00").toISOString();
    // a day with no periods (only emergencies or money) is closed at 11 at night
    const over = last?.at ? new Date(last.at).getTime() + 30 * 60_000 : cairoToUtc(date, "23:00").getTime();
    if (now.getTime() < over || now.getTime() - over > 20 * 3600_000) continue;
    const rows = (await db.execute(sql`select p.full_name, b.visit_type, b.seen_at is not null as seen, b.no_show_at is not null as absent, ${FOLLOW_UP_SQL("b")} as follow, br.name_ar, s.start_time, s.status = 'emergency' as holder
      from bookings b join sessions s on s.id = b.session_id join branches br on br.id = s.branch_id join patient_profiles p on p.id = b.patient_id
      where s.date = ${date} and b.status = 'confirmed' and s.status in ('open', 'emergency') order by br.name_ar, s.start_time, p.full_name`)) as unknown as
      { full_name: string; visit_type: string; seen: boolean; absent: boolean; follow: boolean; name_ar: string; start_time: string; holder: boolean }[];
    const [paid] = (await db.execute(sql`select coalesce(sum(amount), 0)::int as v, count(*)::int as n from payments where status = 'succeeded' and processed_at >= ${start}::timestamptz and processed_at < ${end}::timestamptz`)) as unknown as { v: number; n: number }[];
    const [back] = (await db.execute(sql`select coalesce(sum(amount), 0)::int as v from refunds where status = 'sent' and sent_at >= ${start}::timestamptz and sent_at < ${end}::timestamptz`)) as unknown as { v: number }[];
    const got = Number(paid?.v ?? 0), ret = Number(back?.v ?? 0);
    if (!rows.length && !got && !ret) continue;
    if (!(await claim(`day_end_${date}`, { at: now.toISOString() }))) continue;
    const came = rows.filter((r) => r.seen), absent = rows.filter((r) => r.absent), open = rows.filter((r) => !r.seen && !r.absent);
    const n = (k: string) => rows.filter((r) => !r.absent && r.visit_type === k).length;
    const where = (r: (typeof rows)[number]) => (r.holder ? `${r.name_ar} — طوارئ` : `${r.name_ar} — ${t12(r.start_time)}`);
    const state = (r: (typeof rows)[number]) => (r.seen ? "حضر" : r.absent ? "غائب" : "لم تُسجَّل");
    const subject = `نهاية اليوم: ${rows.length - absent.length} مريض — ${egp(got - ret)}`;
    const text = [
      `تقرير نهاية يوم ${fmtDate(date, "ar")}`, "",
      `المرضى المؤكدون: ${rows.length}`, `• حضر: ${came.length}`, `• غائب: ${absent.length}`, ...(open.length ? [`• لم تُسجَّل حالتهم: ${open.length}`] : []),
      `• عادي: ${n("regular")} — مستعجل: ${n("urgent")} — طوارئ: ${n("emergency")}`, "",
      `المال المستلم اليوم: ${egp(got)} (${paid?.n ?? 0} عملية)`, `المبالغ المرتجعة اليوم: ${egp(ret)}`, `الصافي: ${egp(got - ret)}`,
      ...(absent.length ? ["", "الغائبون:", ...absent.map((r) => `• ${r.full_name} — ${where(r)}`)] : []),
      ...(open.length ? ["", "لم تُسجَّل حالتهم:", ...open.map((r) => `• ${r.full_name} — ${where(r)}`)] : []),
      "", `التفاصيل: ${env.appUrl()}/dashboard`,
    ].join("\n");
    const html = reportHtml(subject, [
      R.title("تقرير نهاية اليوم", fmtDate(date, "ar")),
      R.tiles([
        { label: "حضر", value: String(came.length), unit: "مريض", note: `من ${rows.length} حجز مؤكد` },
        { label: "صافي المال المستلم اليوم", value: (got - ret).toLocaleString("en-US"), unit: "جنيه" },
        { label: "غائب", value: String(absent.length) },
        { label: "لم تُسجَّل حالتهم", value: String(open.length) },
      ]),
      R.section("أنواع الزيارات والمال"),
      R.pairs([["عادي", String(n("regular"))], ["مستعجل", String(n("urgent"))], ["طوارئ", String(n("emergency"))], ["المال المستلم", `${egp(got)} (${paid?.n ?? 0} عملية)`], ["المبالغ المرتجعة", egp(ret)], ["الصافي", egp(got - ret)]]),
      rows.length > 0 && R.section("المرضى"),
      R.table(["المريض", "الفترة", "النوع", "الحالة"], rows.map((r) => [r.full_name, where(r), `${visitWord(r.visit_type)}، ${r.follow ? "متابعة" : "كشف أول"}`, state(r)])),
      open.length > 0 && R.note("من لم تُسجَّل حالتهم: لم يضغط أحد «تم» أو «غائب» أمام أسمائهم في شاشة عيادة اليوم."),
      R.button("فتح لوحة التحكم", `${env.appUrl()}/dashboard`),
    ]);
    for (const e of to) await sendEmail({ to: e, subject, text, html });
    sent += to.length;
  }
  return sent;
}

/**
 * Clinic periods (not online) that start within the next day with fewer confirmed patients than the doctor's number:
 * one e-mail for all of them, each period reported once, so he can merge or cancel in time.
 */
export async function sendQuietPeriods(now: Date = new Date()) {
  const to = await staffRecipients("period_quiet");
  if (!to.length) return 0;
  const { getSetting } = await import("./settings");
  const below = Math.max(1, (await getSetting("mailAlerts")).quietBelow);
  const from = new Date(now.getTime() + 2 * 3600_000).toISOString(), until = new Date(now.getTime() + 24 * 3600_000).toISOString();
  const rows = (await db.execute(sql`select s.id, s.branch_id, s.date::text as date, s.exception_id, s.start_time, s.end_time, br.name_ar, (s.capacity_regular + s.capacity_urgent)::int as places,
      (select count(*)::int from bookings b where b.session_id = s.id and b.status = 'confirmed') as booked
    from sessions s join branches br on br.id = s.branch_id
    where s.status = 'open' and not br.is_online and br.active and s.starts_at > ${from}::timestamptz and s.starts_at <= ${until}::timestamptz order by s.starts_at`)) as unknown as
    { id: string; branch_id: string; date: string; exception_id: string | null; start_time: string; end_time: string; name_ar: string; places: number; booked: number }[];
  const { closedForRest } = await import("./schedule");
  const quiet: typeof rows = [];
  for (const r of rows) {
    if (Number(r.booked) >= below || Number(r.places) < 1) continue;
    if (await closedForRest(db, { branchId: r.branch_id, date: r.date, exceptionId: r.exception_id })) continue; // a rest week: nobody can book there anyway
    if (await claim(`period_quiet_${r.id}`, { at: now.toISOString() })) quiet.push(r);
  }
  if (!quiet.length) return 0;
  const line = (r: (typeof rows)[number]) => `${fmtDate(r.date, "ar")} — ${r.name_ar}، ${t12(r.start_time)} – ${t12(r.end_time)}`;
  const subject = quiet.length === 1 ? `فترة شبه فارغة: ${quiet[0].booked} مريض — ${fmtDate(quiet[0].date, "ar")}` : `فترات شبه فارغة: ${quiet.length}`;
  const text = `فترات قريبة فيها أقل من ${below} مرضى مؤكدين:\n\n${quiet.map((r) => `• ${line(r)}: ${r.booked} من ${r.places}`).join("\n")}\n\nيمكنك دمجها مع فترة أخرى أو تغيير موعدها من صفحة «مواعيد العمل»: ${env.appUrl()}/dashboard/schedule`;
  const html = reportHtml(subject, [
    R.title("فترات قريبة شبه فارغة", `أقل من ${below} مرضى مؤكدين قبل الموعد بيوم`),
    R.table(["اليوم", "المكان والفترة", "المؤكدون"], quiet.map((r) => [fmtDate(r.date, "ar"), `${r.name_ar}، ${t12(r.start_time)} – ${t12(r.end_time)}`, `${r.booked} من ${r.places}`])),
    R.note("يمكنك دمج الفترة مع فترة أخرى في اليوم نفسه أو تغيير موعدها، وسيُبلَّغ المرضى تلقائيًا."),
    R.button("صفحة «مواعيد العمل»", `${env.appUrl()}/dashboard/schedule`),
  ]);
  for (const e of to) await sendEmail({ to: e, subject, text, html });
  return to.length;
}

/** Transfer receipts nobody reviewed within the time set under the manual transfer details: one e-mail, each booking once. */
export async function sendTransferWaiting(now: Date = new Date()) {
  const to = await staffRecipients("transfer_waiting");
  if (!to.length) return 0;
  const { overdueReviews } = await import("./bookings");
  const late: Awaited<ReturnType<typeof overdueReviews>> = [];
  for (const r of await overdueReviews(now)) if (await claim(`transfer_wait_${r.id}`, { at: now.toISOString() })) late.push(r);
  if (!late.length) return 0;
  const since = (iso: string) => { const h = Math.max(1, Math.round((now.getTime() - Date.parse(iso)) / 3600_000)); return h === 1 ? "ساعة" : h === 2 ? "ساعتين" : h <= 10 ? `${h} ساعات` : `${h} ساعة`; };
  const subject = late.length === 1 ? `تحويل ينتظر التأكيد — ${late[0].code}` : `تحويلات تنتظر التأكيد: ${late.length}`;
  const text = `إيصالات تحويل رفعها المرضى ولم تُراجَع بعد:\n\n${late.map((r) => `• ${r.code} — ${r.name}: منذ ${since(r.receiptAt)}`).join("\n")}\n\nقائمة التحويلات: ${env.appUrl()}/dashboard/transfers`;
  const html = reportHtml(subject, [
    R.title("تحويلات تنتظر التأكيد", "رفع المرضى إيصالاتها ولم يراجعها أحد بعد"),
    R.table(["المريض", "رقم الحجز", "ينتظر منذ"], late.map((r) => [r.name, r.code, since(r.receiptAt)])),
    R.button("قائمة التحويلات", `${env.appUrl()}/dashboard/transfers`),
  ]);
  for (const e of to) await sendEmail({ to: e, subject, text, html });
  return to.length;
}

const csv = (rows: unknown[][]) => "\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\n"); // csvCell also blocks spreadsheet formulas

/** Weekly backup to the doctor: every booking and every patient as spreadsheet files (open in Excel). */
/** Bookings + patients CSVs in one zip; AES-256 encrypted when BACKUP_ZIP_PASSWORD is set (never commit it). */
export async function backupZip(date: string) {
  const bookings = (await db.execute(sql`
    select b.code, s.date, s.start_time, br.name_ar as branch, b.visit_type, b.status, ${FOLLOW_UP_SQL("b")} as is_follow_up, b.no_show_at is not null as no_show,
      'P-' || lpad(p.file_no::text, 5, '0') as file_no, p.full_name, p.phone, b.price, b.amount_paid, b.source, b.residence_country, b.created_at
    from bookings b join sessions s on s.id = b.session_id join branches br on br.id = s.branch_id join patient_profiles p on p.id = b.patient_id
    order by s.date desc, s.start_time`)) as unknown as Record<string, unknown>[];
  const patients = (await db.execute(sql`
    select 'P-' || lpad(p.file_no::text, 5, '0') as file_no, p.full_name, p.phone, p.age, p.gender, u.email, p.created_at,
      (select count(*) from bookings b where b.patient_id = p.id and b.status = 'confirmed')::int as bookings
    from patient_profiles p left join users u on u.id = p.account_id where p.anonymized = false order by p.created_at desc`)) as unknown as Record<string, unknown>[];
  const bCsv = csv([["الكود", "التاريخ", "الساعة", "الفرع", "النوع", "الحالة", "متابعة", "لم يحضر", "رقم الملف", "المريض", "الموبايل", "السعر", "المدفوع", "المصدر", "بلد الإقامة", "تاريخ الحجز"], ...bookings.map((r) => Object.values(r))]);
  const pCsv = csv([["رقم الملف", "الاسم", "الموبايل", "السن", "النوع", "البريد", "تاريخ التسجيل", "عدد الحجوزات المؤكدة"], ...patients.map((r) => Object.values(r))]);
  const payments = (await db.execute(sql`
    select b.code, p.purpose, p.provider, p.method, p.amount, p.currency, p.status, p.reference, p.processed_at, p.created_at
    from payments p join bookings b on b.id = p.booking_id order by p.created_at desc`)) as unknown as Record<string, unknown>[];
  const refunds = (await db.execute(sql`
    select b.code, r.amount, r.status, r.reason, r.method, r.reference, r.sent_at, r.created_at
    from refunds r join bookings b on b.id = r.booking_id order by r.created_at desc`)) as unknown as Record<string, unknown>[];
  const expenses = (await db.execute(sql`
    select 'one-off' as kind, e.date::text as month_or_date, e.category, e.amount, coalesce(e.note, '') as note from expenses e
    union all select 'monthly', r.start_month || ' → ' || coalesce(r.end_month, ''), r.category, r.monthly_amount, r.name from recurring_expenses r
    union all select 'salary', m.start_month || ' → ' || coalesce(m.end_month, ''), m.title, m.monthly_salary, m.name from employees m
    order by 1, 2 desc`)) as unknown as Record<string, unknown>[];
  const payCsv = csv([["الكود", "الغرض", "الجهة", "الطريقة", "المبلغ", "العملة", "الحالة", "المرجع", "وقت التنفيذ", "وقت التسجيل"], ...payments.map((r) => Object.values(r))]);
  const refCsv = csv([["الكود", "المبلغ", "الحالة", "السبب", "الطريقة", "المرجع", "وقت الإرسال", "وقت الطلب"], ...refunds.map((r) => Object.values(r))]);
  const expCsv = csv([["النوع", "الشهر/التاريخ", "البند", "المبلغ", "ملاحظة/الاسم"], ...expenses.map((r) => Object.values(r))]);
  const { ZipWriter, Uint8ArrayWriter, TextReader } = await import("@zip.js/zip.js");
  const password = process.env.BACKUP_ZIP_PASSWORD || undefined;
  const w = new ZipWriter(new Uint8ArrayWriter(), password ? { password, encryptionStrength: 3 } : {});
  await w.add(`bookings-${date}.csv`, new TextReader(bCsv));
  await w.add(`patients-${date}.csv`, new TextReader(pCsv));
  await w.add(`payments-${date}.csv`, new TextReader(payCsv));
  await w.add(`refunds-${date}.csv`, new TextReader(refCsv));
  await w.add(`expenses-${date}.csv`, new TextReader(expCsv));
  return { zip: Buffer.from(await w.close()), encrypted: !!password, bookings: bookings.length, patients: patients.length };
}

export async function sendWeeklyBackup(date: string) {
  const to = await staffRecipients("weekly_backup");
  if (!to.length) return 0;
  // patient data never travels by email unprotected: without the backup password only a reminder is sent
  if (!process.env.BACKUP_ZIP_PASSWORD) {
    for (const e of to) await sendEmail({ to: e, subject: `النسخة الاحتياطية الأسبوعية لم تُرسَل — ${date}`,
      text: `لم نرفق النسخة الاحتياطية لأن كلمة سر حمايتها غير مضبوطة (BACKUP_ZIP_PASSWORD).\nيمكنك تنزيلها الآن من لوحة التحكم: ${env.appUrl()}/dashboard\nأو اطلب ضبط كلمة السر ليصلك الملف المحمي كل أسبوع.` });
    return to.length;
  }
  const z = await backupZip(date);
  for (const e of to) await sendEmail({
    to: e, subject: `نسخة احتياطية أسبوعية — ${date}`,
    text: `مرفق ملف مضغوط محمي بكلمة سر النسخ الاحتياطي، يفتح في إكسل:\n• كل الحجوزات (${z.bookings})\n• كل المرضى (${z.patients})\n• المدفوعات والمبالغ المرتجعة والمصروفات`,
    attachments: [{ filename: `backup-${date}.zip`, content: z.zip }],
  });
  return to.length;
}

/** Tell the online-consultation staff about tomorrow's online consultations that still have no time. */
export async function alertUnscheduledOnline(tomorrow: string) {
  const rows = (await db.execute(sql`
    select b.code, p.full_name from bookings b join sessions s on s.id = b.session_id join branches br on br.id = s.branch_id
    join patient_profiles p on p.id = b.patient_id
    where br.is_online and b.status = 'confirmed' and b.appointment_time is null and s.date = ${tomorrow} and s.status = 'open'`)) as unknown as { code: string; full_name: string }[];
  if (!rows.length) return 0;
  let n = 0;
  for (const email of await staffRecipients("online_no_time")) {
    await sendEmail({ to: email, subject: `تنبيه: ${rows.length} استشارة أونلاين غدًا بدون ساعة محددة`,
      text: `هذه الاستشارات موعدها غدًا ولم تُحدَّد ساعتها بعد:\n${rows.map((r) => `• ${r.full_name} (${r.code})`).join("\n")}\n\nلتحديد الساعة: ${env.appUrl()}/dashboard` });
    n++;
  }
  return n;
}

/** Morning of the session day: tell staff which online patients are to be called by phone, with their numbers. */
export async function alertPhoneCalls(today: string) {
  const rows = (await db.execute(sql`
    select b.code, b.appointment_time, p.full_name, p.phone from bookings b join sessions s on s.id = b.session_id
    join branches br on br.id = s.branch_id join patient_profiles p on p.id = b.patient_id
    where br.is_online and b.status = 'confirmed' and b.call_by_phone and s.date = ${today} and s.status in ('open', 'emergency')
    order by b.appointment_time nulls last`)) as unknown as { code: string; appointment_time: string | null; full_name: string; phone: string }[];
  if (!rows.length) return 0;
  const text = `استشارات اليوم بمكالمة هاتفية (لا يوجد رابط فيديو، العيادة هي التي تتصل بالمريض):\n\n${rows.map((r) => `• ${r.appointment_time ? t12(r.appointment_time) : "بدون ساعة"} — ${r.full_name} — ${r.phone} (${r.code})`).join("\n")}\n\nالتفاصيل: ${env.appUrl()}/dashboard/bookings`;
  let n = 0;
  for (const email of await staffRecipients("phone_calls")) {
    await sendEmail({ to: email, subject: `تنبيه: ${rows.length} مريض سنتصل به هاتفيًا اليوم`, text });
    n++;
  }
  return n;
}

/* ---------------- Change since the period before ---------------- */

/** How a count moved since the period before, in words. `moreIsGood` is false for absences. */
function countChange(cur: number, prev: number, vs: string, moreIsGood = true): NonNullable<Change> {
  if (cur === prev) return { dir: "same", text: `مثل ${vs}`, good: true };
  return cur > prev ? { dir: "up", text: `أكثر بـ ${cur - prev} عن ${vs}`, good: moreIsGood } : { dir: "down", text: `أقل بـ ${prev - cur} عن ${vs}`, good: !moreIsGood };
}
/** How an amount moved: a percentage when the period before was above zero, otherwise the difference in pounds. */
function moneyChange(cur: number, prev: number, vs: string): NonNullable<Change> {
  if (cur === prev) return { dir: "same", text: `مثل ${vs}`, good: true };
  const up = cur > prev;
  const pct = prev > 0 ? Math.abs(Math.round(((cur - prev) / prev) * 100)) : null;
  const by = pct == null ? `بـ ${egp(Math.abs(cur - prev))}` : pct === 0 ? "بأقل من 1%" : `بنسبة ${pct}%`;
  return { dir: up ? "up" : "down", text: `${up ? "أعلى" : "أقل"} ${by} عن ${vs}`, good: up };
}
const monthNameOf = (month: string) => new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${month}-15T12:00:00Z`));
const monthBefore = (month: string) => { const [y, m] = month.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };

/**
 * Monthly report to the doctor (owner accounts, looked up when it is sent), on the 1st for the month before
 * (or on one of the four days after it, when the job did not run on the 1st, so a missed morning does not lose the month):
 * visits that took place, online visits, patients who are not Egyptian and their nationalities, income and profit,
 * each beside how it moved since the month before that.
 * Sent once per month even if the daily job runs again; can be turned off by the doctor.
 */
export async function sendMonthlyReport(today: string) {
  if (Number(today.slice(8, 10)) > 5) return 0;
  const { getSettings } = await import("./settings");
  const cfg = await getSettings(["monthlyReport", "weeklyDigest"]);
  if (!cfg.monthlyReport.enabled) return 0;
  // chosen to arrive inside the weekly summary instead (only while that summary is on; otherwise the 1st stays)
  const insideWeekly = cfg.monthlyReport.mode === "with_weekly" && cfg.weeklyDigest.enabled;
  const month = monthBefore(today.slice(0, 7));
  const markKey = `monthly_report_${month}`;
  const [done] = await db.select().from(schema.settings).where(eq(schema.settings.key, markKey));
  if (done) return 0;
  let to = await staffRecipients("monthly_report");
  if (insideWeekly) {
    // someone who switched the weekly summary off for themselves would get no report at all: theirs stays on the 1st
    const weekly = new Set(await staffRecipients("weekly_digest"));
    to = to.filter((e) => !weekly.has(e));
  }
  if (!to.length) return 0;
  const from = `${month}-01`, until = `${today.slice(0, 7)}-01`;
  const monthName = monthNameOf(month), before = monthBefore(month), beforeName = `شهر ${monthNameOf(before)}`;
  const visits = (await db.execute(sql`
    select b.visit_type, br.is_online, ${FOLLOW_UP_SQL("b")} as follow, br.name_ar as branch, b.patient_id, b.nationality
    from bookings b join sessions s on s.id = b.session_id join branches br on br.id = s.branch_id
    where b.status = 'confirmed' and b.no_show_at is null and s.status <> 'cancelled' and s.date >= ${from} and s.date < ${until} and s.starts_at <= now()`)) as unknown as
    { visit_type: string; is_online: boolean; follow: boolean; branch: string; patient_id: string; nationality: string | null }[];
  const [was] = (await db.execute(sql`select count(*)::int as n from bookings b join sessions s on s.id = b.session_id
    where b.status = 'confirmed' and b.no_show_at is null and s.status <> 'cancelled' and s.date >= ${`${before}-01`} and s.date < ${from}`)) as unknown as { n: number }[];
  const missed = (await db.execute(sql`select count(*)::int as n from bookings b join sessions s on s.id = b.session_id
    where b.no_show_at is not null and s.date >= ${from} and s.date < ${until}`)) as unknown as { n: number }[];
  const { countryName } = await import("@/lib/countries");
  const foreign = new Map<string, Set<string>>();
  for (const v of visits) if (v.nationality && v.nationality !== "EG") (foreign.get(v.nationality) ?? foreign.set(v.nationality, new Set()).get(v.nationality)!).add(v.patient_id);
  const byBranch = new Map<string, number>();
  for (const v of visits) byBranch.set(v.branch, (byBranch.get(v.branch) ?? 0) + 1);
  const { profitForYear } = await import("./business");
  const year = await profitForYear(Number(month.slice(0, 4)));
  const p = year.find((x) => x.month === month);
  const pp = before.slice(0, 4) === month.slice(0, 4) ? year.find((x) => x.month === before) : (await profitForYear(Number(before.slice(0, 4)))).find((x) => x.month === before);
  const n = (k: string) => visits.filter((v) => v.visit_type === k).length;
  const firsts = visits.filter((v) => !v.follow).length, follows = visits.filter((v) => v.follow).length, online = visits.filter((v) => v.is_online).length;
  const absent = Number(missed[0]?.n ?? 0), foreignCount = [...foreign.values()].reduce((s, x) => s + x.size, 0);
  const foreignRows = [...foreign].sort((a, b) => b[1].size - a[1].size).map(([c, s]) => [countryName(c, "ar"), String(s.size)]);
  const revenue = p?.revenue ?? 0, profit = p?.profit ?? 0, visitsWas = Number(was?.n ?? 0);
  // the first month has nothing before it to compare with
  const compared = visitsWas > 0 || !!(pp && (pp.revenue || pp.refunds));
  const chVisits = compared ? countChange(visits.length, visitsWas, beforeName) : null;
  const chRevenue = compared ? moneyChange(revenue, pp?.revenue ?? 0, beforeName) : null;
  const chProfit = compared ? moneyChange(profit, pp?.profit ?? 0, beforeName) : null;
  const lines = [
    `تقرير شهر ${monthName}`,
    "",
    `الحالات التي تم الكشف عليها: ${visits.length}`,
    `• كشف أول: ${firsts} — متابعة: ${follows}`,
    `• عادي: ${n("regular")} — مستعجل: ${n("urgent")} — طوارئ: ${n("emergency")}`,
    ...[...byBranch].map(([b, c]) => `• ${b}: ${c}`),
    `• حجزوا ولم يحضروا: ${absent}`,
    "",
    `الاستشارات الأونلاين: ${online}`,
    "",
    `مرضى غير مصريين: ${foreignCount}`,
    ...foreignRows.map(([c, k]) => `• ${c}: ${k}`),
    "",
    `الإيرادات: ${egp(revenue)}`,
    `المبالغ المرتجعة: ${egp(p?.refunds ?? 0)}`,
    `المرتبات: ${egp(p?.salaries ?? 0)} — الإيجار والأقساط: ${egp(p?.fixed ?? 0)} — مصاريف أخرى: ${egp(p?.other ?? 0)}`,
    `صافي الربح: ${egp(profit)}`,
    ...(compared ? ["", `مقارنة ب${beforeName}`, `• الحالات: ${chVisits!.text}`, `• الإيرادات: ${chRevenue!.text}`, `• صافي الربح: ${chProfit!.text}`] : []),
    "",
    `التفاصيل في لوحة التحكم: ${env.appUrl()}/dashboard/money?tab=profit`,
  ];
  const subject = `التقرير الشهري — ${monthName}`;
  const html = reportHtml(subject, [
    R.title("التقرير الشهري", `شهر ${monthName}`),
    R.tiles([
      { label: "الحالات التي تم الكشف عليها", value: String(visits.length), unit: "حالة", change: chVisits },
      { label: "الإيرادات", value: revenue.toLocaleString("en-US"), unit: "جنيه", change: chRevenue },
      { label: "صافي الربح", value: profit.toLocaleString("en-US"), unit: "جنيه", change: chProfit },
      { label: "حجزوا ولم يحضروا", value: String(absent) },
    ]),
    R.section("أنواع الزيارات"),
    R.table(["النوع", "العدد"], [["عادي", String(n("regular"))], ["مستعجل", String(n("urgent"))], ["طوارئ", String(n("emergency"))], ["كشف أول", String(firsts)], ["متابعة", String(follows)], ["استشارات أونلاين", String(online)]]),
    byBranch.size > 0 && R.section("الزيارات في كل مكان"),
    R.table(["المكان", "الزيارات"], [...byBranch].map(([b, c]) => [b, String(c)])),
    foreignCount > 0 && R.section(`مرضى غير مصريين: ${foreignCount}`),
    R.table(["الجنسية", "المرضى"], foreignRows),
    R.section("الدخل والمصروفات"),
    R.pairs([["الإيرادات", egp(revenue)], ["المبالغ المرتجعة", egp(p?.refunds ?? 0)], ["المرتبات", egp(p?.salaries ?? 0)], ["الإيجار والأقساط", egp(p?.fixed ?? 0)], ["مصاريف أخرى", egp(p?.other ?? 0)], ["صافي الربح", egp(profit)]]),
    !compared && R.note("لا توجد مقارنة في هذا التقرير لأنه لا توجد أرقام للشهر السابق."),
    R.button("صفحة الأرباح", `${env.appUrl()}/dashboard/money?tab=profit`),
  ]);
  for (const e of to) await sendEmail({ to: e, subject, text: lines.join("\n"), html });
  await db.insert(schema.settings).values({ key: markKey, value: { at: new Date().toISOString(), to: to.length } }).onConflictDoNothing();
  return to.length;
}


/* ---------------- Weekly summary ---------------- */

/** Figures for the Cairo dates from `from` up to (not including) `until`. */
export async function periodStats(from: string, until: string) {
  const visits = (await db.execute(sql`
    select b.visit_type, ${FOLLOW_UP_SQL("b")} as follow, br.name_ar as branch
    from bookings b join sessions s on s.id = b.session_id join branches br on br.id = s.branch_id
    where b.status = 'confirmed' and b.no_show_at is null and s.status <> 'cancelled' and s.date >= ${from} and s.date < ${until} and s.starts_at <= now()`)) as unknown as
    { visit_type: string; follow: boolean; branch: string }[];
  const [missed] = (await db.execute(sql`select count(*)::int as n from bookings b join sessions s on s.id = b.session_id
    where b.no_show_at is not null and s.date >= ${from} and s.date < ${until}`)) as unknown as { n: number }[];
  const start = cairoToUtc(from, "00:00").toISOString(), end = cairoToUtc(until, "00:00").toISOString();
  const [paid] = (await db.execute(sql`select coalesce(sum(amount), 0)::int as v from payments
    where status = 'succeeded' and processed_at >= ${start}::timestamptz and processed_at < ${end}::timestamptz`)) as unknown as { v: number }[];
  const [back] = (await db.execute(sql`select coalesce(sum(amount), 0)::int as v from refunds
    where status = 'sent' and sent_at >= ${start}::timestamptz and sent_at < ${end}::timestamptz`)) as unknown as { v: number }[];
  const [courtesy] = (await db.execute(sql`select count(*)::int as n from bookings b join sessions s on s.id = b.session_id
    where b.status = 'confirmed' and b.complimentary and s.status <> 'cancelled' and s.date >= ${from} and s.date < ${until}`)) as unknown as { n: number }[];
  const ratings = (await db.execute(sql`select p.full_name, b.progress_rating from bookings b join sessions s on s.id = b.session_id join patient_profiles p on p.id = b.patient_id
    where b.status = 'confirmed' and b.progress_rating is not null and s.status <> 'cancelled' and s.date >= ${from} and s.date < ${until} order by p.full_name`)) as unknown as { full_name: string; progress_rating: number }[];
  const byBranch = new Map<string, number>();
  for (const v of visits) byBranch.set(v.branch, (byBranch.get(v.branch) ?? 0) + 1);
  const better = ratings.filter((r) => Number(r.progress_rating) >= 0);
  return {
    attended: visits.length, first: visits.filter((v) => !v.follow).length, follow: visits.filter((v) => v.follow).length,
    regular: visits.filter((v) => v.visit_type === "regular").length, urgent: visits.filter((v) => v.visit_type === "urgent").length, emergency: visits.filter((v) => v.visit_type === "emergency").length,
    byBranch: [...byBranch], missed: Number(missed?.n ?? 0),
    paid: Number(paid?.v ?? 0), back: Number(back?.v ?? 0), courtesy: Number(courtesy?.n ?? 0),
    answered: ratings.length, worse: ratings.filter((r) => Number(r.progress_rating) < 0).map((r) => r.full_name),
    /** average of the "how much better" answers, as a percentage (answers of "worse" are counted apart) */
    avgBetter: better.length ? Math.round((better.reduce((n, r) => n + Number(r.progress_rating), 0) / better.length) * 10) : null,
  };
}

type Sections = Record<DigestSection, boolean>;
type Stats = Awaited<ReturnType<typeof periodStats>>;
const hasData = (st: Stats) => !!(st.attended || st.missed || st.paid || st.back);

function statLines(st: Stats, on: Sections) {
  const out: string[] = [];
  if (on.visits) out.push("الزيارات", `• حضر: ${st.attended} — كشف أول: ${st.first}، متابعة: ${st.follow}`, `• عادي: ${st.regular} — مستعجل: ${st.urgent} — طوارئ: ${st.emergency}`, ...st.byBranch.map(([b, c]) => `• ${b}: ${c}`), "");
  if (on.absent) out.push("الغياب", `• حجزوا ولم يحضروا: ${st.missed}`, "");
  if (on.money) out.push("الدخل", `• المدفوعات المستلمة: ${egp(st.paid)}`, `• المبالغ المرتجعة: ${egp(st.back)}`, `• الصافي: ${egp(st.paid - st.back)}`, ...(st.courtesy ? [`• زيارات مجاملة بلا مقابل: ${st.courtesy}`] : []), "");
  if (on.progress) out.push("تقييم التحسّن (إجابات المرضى قبل زياراتهم)",
    ...(st.answered ? [`• أجاب: ${st.answered}${st.avgBetter != null ? ` — متوسط التحسّن: ${st.avgBetter}%` : ""}`, `• قالوا إنهم أسوأ: ${st.worse.length}${st.worse.length ? ` — ${st.worse.join("، ")}` : ""}`] : ["• لا توجد إجابات في هذه المدة."]), "");
  return out;
}
/** The same figures against the period before (`vs` names it). Nothing when that period had no figures at all. */
function compareLines(st: Stats, prev: Stats | null, on: Sections, vs: string) {
  if (!prev) return [];
  const out: string[] = [];
  if (on.visits) out.push(`• الزيارات: ${countChange(st.attended, prev.attended, vs).text}`);
  if (on.absent) out.push(`• الغياب: ${countChange(st.missed, prev.missed, vs, false).text}`);
  if (on.money) out.push(`• صافي الدخل: ${moneyChange(st.paid - st.back, prev.paid - prev.back, vs).text}`);
  return out.length ? [`مقارنة ب${vs}`, ...out, ""] : [];
}
/** The figures of one stretch of days as designed blocks: big numbers with their change, then the details. */
function statBlocks(st: Stats, on: Sections, prev: Stats | null, vs: string) {
  const net = st.paid - st.back;
  const tiles: Tile[] = [];
  if (on.visits) tiles.push({ label: "الزيارات", value: String(st.attended), unit: "زيارة", change: prev && countChange(st.attended, prev.attended, vs) });
  if (on.money) tiles.push({ label: "صافي الدخل", value: net.toLocaleString("en-US"), unit: "جنيه", change: prev && moneyChange(net, prev.paid - prev.back, vs) });
  if (on.absent) tiles.push({ label: "حجزوا ولم يحضروا", value: String(st.missed), change: prev && countChange(st.missed, prev.missed, vs, false) });
  if (on.visits) tiles.push({ label: "كشف أول", value: String(st.first), unit: "زيارة", note: `متابعة: ${st.follow}` });
  return [
    tiles.length > 0 && R.tiles(tiles),
    on.visits && R.section("أنواع الزيارات والأماكن"),
    on.visits && R.table(["النوع", "العدد"], [["عادي", String(st.regular)], ["مستعجل", String(st.urgent)], ["طوارئ", String(st.emergency)]]),
    on.visits && R.table(["المكان", "الزيارات"], st.byBranch.map(([b, c]) => [b, String(c)])),
    on.money && R.section("الدخل"),
    on.money && R.pairs([["المدفوعات المستلمة", egp(st.paid)], ["المبالغ المرتجعة", egp(st.back)], ["الصافي", egp(net)], ...(st.courtesy ? [["زيارات مجاملة بلا مقابل", String(st.courtesy)] as [string, string]] : [])]),
    on.progress && R.section("تقييم التحسّن"),
    on.progress && (st.answered
      ? R.pairs([["أجابوا قبل زياراتهم", String(st.answered)], ...(st.avgBetter != null ? [["متوسط التحسّن", `${st.avgBetter}%`] as [string, string]] : []), ["قالوا إنهم أسوأ", st.worse.length ? `${st.worse.length} — ${st.worse.join("، ")}` : "0"]])
      : R.note("لا توجد إجابات في هذه المدة.")),
  ];
}

/** The moment the summary last fell due: the chosen weekday and hour (Cairo), at or before `now`. */
export function weeklyDue(day: number, hour: number, now: Date) {
  const today = cairoDate(now);
  let back = (weekdayOf(today) - day + 7) % 7;
  if (back === 0 && Number(cairoTime(now).slice(0, 2)) < hour) back = 7;
  const date = addDays(today, -back);
  return { date, at: cairoToUtc(date, `${String(hour).padStart(2, "0")}:00`) };
}

/** The weekly summary due on `due` (covering the seven days before it), with or without the four-week part: as text and as a designed e-mail. */
export async function weeklyDigestText(due: string, on: Sections, fourWeeks: boolean) {
  const from = addDays(due, -7);
  const week = await periodStats(from, due);
  // the week before: only when it has figures (the first week has nothing to compare with)
  const before = on.compare ? await periodStats(addDays(from, -7), from) : null;
  const prev = before && hasData(before) ? before : null;
  const range = `من ${fmtDate(from, "ar")} إلى ${fmtDate(addDays(due, -1), "ar")}`;
  const lines = [`الملخص الأسبوعي: ${range}`, "", ...statLines(week, on), ...compareLines(week, prev, on, "الأسبوع السابق")];
  const next = (await db.execute(sql`select s.date::text as date, br.name_ar, count(*)::int as n
    from bookings b join sessions s on s.id = b.session_id join branches br on br.id = s.branch_id
    where b.status = 'confirmed' and s.status <> 'cancelled' and s.date >= ${due} and s.date < ${addDays(due, 7)}
    group by s.date, br.name_ar order by s.date, br.name_ar`)) as unknown as { date: string; name_ar: string; n: number }[];
  const ahead = next.reduce((n, r) => n + Number(r.n), 0);
  if (on.upcoming) lines.push("الأسبوع القادم", `• حجوزات مؤكدة حتى الآن: ${ahead}`, ...next.map((r) => `• ${fmtDate(r.date, "ar")} — ${r.name_ar}: ${r.n}`), "");
  // a closed clinic (a holiday): nothing happened in the week and nothing is booked for the next one
  const nothing = !week.attended && !week.missed && !week.paid && !week.back && !week.courtesy && !week.answered && !ahead;
  const blocks: (string | false | null)[] = [
    R.title("الملخص الأسبوعي", range),
    ...statBlocks(week, on, prev, "الأسبوع السابق"),
    on.compare && !prev && R.note("لا توجد مقارنة في هذا الملخص لأنه لا توجد أرقام للأسبوع السابق."),
    on.upcoming && R.section(`الأسبوع القادم — ${ahead} حجز مؤكد حتى الآن`),
    on.upcoming && R.table(["اليوم", "المكان", "الحجوزات"], next.map((r) => [fmtDate(r.date, "ar"), r.name_ar, String(r.n)])),
  ];
  if (fourWeeks) {
    const f4 = addDays(due, -28);
    const four = await periodStats(f4, due);
    const before4 = on.compare ? await periodStats(addDays(f4, -28), f4) : null;
    const prev4 = before4 && hasData(before4) ? before4 : null;
    const range4 = `من ${fmtDate(f4, "ar")} إلى ${fmtDate(addDays(due, -1), "ar")}`;
    lines.push("────────", `آخر أربعة أسابيع: ${range4}`, "", ...statLines(four, on), ...compareLines(four, prev4, on, "الأسابيع الأربعة السابقة"));
    if (on.money) lines.push("صافي الربح بعد المرتبات والمصاريف يُحسب بالشهر الميلادي، وتجده في صفحة «الأرباح».", "");
    blocks.push(`<div style="height:14px"></div>`, R.title("آخر أربعة أسابيع", range4), ...statBlocks(four, on, prev4, "الأسابيع الأربعة السابقة"),
      on.money && R.note("صافي الربح بعد المرتبات والمصاريف يُحسب بالشهر الميلادي، وتجده في صفحة «الأرباح»."));
  }
  lines.push(`لتغيير محتوى هذا الملخص أو موعده أو إيقافه: ${env.appUrl()}/dashboard/emails`);
  blocks.push(R.button("تغيير محتوى الملخص أو موعده", `${env.appUrl()}/dashboard/emails`));
  const subject = `الملخص الأسبوعي: ${week.attended} زيارة`;
  return { text: lines.join("\n"), html: reportHtml(subject, blocks), subject, attended: week.attended, nothing };
}

/**
 * Weekly summary to the doctor (owner accounts that keep it on), on the weekday and hour chosen in the clinic settings.
 * Called every hour and again by the daily job: it sends once per week — the first call at or after the chosen moment
 * claims that week — and never more than a day and a half late. With the monthly report set to "with the weekly
 * summary", each summary also carries the last four weeks for those who keep the monthly report on.
 * Two summaries never go out within three and a half days of each other (changing the chosen day must not send a
 * second one for the same week), and a week with nothing at all in it and nothing booked ahead sends nothing.
 */
export async function sendWeeklyDigest(now: Date = new Date()) {
  const { getSettings, DEFAULTS } = await import("./settings");
  const cfg = await getSettings(["weeklyDigest", "monthlyReport"]);
  const w = cfg.weeklyDigest;
  if (!w.enabled) return 0;
  const due = weeklyDue(w.day, w.hour, now);
  if (now.getTime() - due.at.getTime() > 36 * 3600_000) return 0;
  const to = await staffRecipients("weekly_digest");
  if (!to.length) return 0;
  const sentBefore = await db.select({ value: schema.settings.value }).from(schema.settings).where(sql`${schema.settings.key} like 'weekly\\_digest\\_%' and ${schema.settings.key} <> ${`weekly_digest_${due.date}`}`);
  if (sentBefore.some((m) => { const at = Date.parse(String((m.value as { at?: string })?.at ?? "")); return at <= now.getTime() && now.getTime() - at < 84 * 3600_000; })) return 0;
  if (!(await claim(`weekly_digest_${due.date}`, { at: now.toISOString(), to: to.length }))) return 0; // this week's summary already went out
  const on = { ...DEFAULTS.weeklyDigest.sections, ...w.sections };
  const monthlyToo = cfg.monthlyReport.enabled && cfg.monthlyReport.mode === "with_weekly" ? new Set(await staffRecipients("monthly_report")) : new Set<string>();
  const plain = await weeklyDigestText(due.date, on, false);
  const full = monthlyToo.size ? await weeklyDigestText(due.date, on, true) : plain;
  // an empty week goes only to those who also read the last four weeks in it
  const readers = plain.nothing ? to.filter((e) => monthlyToo.has(e)) : to;
  for (const e of readers) { const m = monthlyToo.has(e) ? full : plain; await sendEmail({ to: e, subject: plain.subject, text: m.text, html: m.html }); }
  return readers.length;
}

/* ---------------- Weekly alerts the doctor may switch on ---------------- */

/**
 * At the weekly summary's day and hour (whether or not that summary is on), once a week: an alert when the week's net
 * income is under the floor the doctor set, and the patients who this week reached the chosen number of months
 * without a visit. Each goes only to owners who switched it on; nothing to say sends nothing.
 */
export async function sendWeeklyAlerts(now: Date = new Date()) {
  const { getSettings } = await import("./settings");
  const cfg = await getSettings(["weeklyDigest", "mailAlerts"]);
  const due = weeklyDue(cfg.weeklyDigest.day, cfg.weeklyDigest.hour, now);
  if (now.getTime() - due.at.getTime() > 36 * 3600_000) return 0;
  const incomeTo = cfg.mailAlerts.incomeFloorWeekly > 0 ? await staffRecipients("income_low") : [];
  const lapsedTo = await staffRecipients("lapsed_patients");
  if (!incomeTo.length && !lapsedTo.length) return 0;
  if (!(await claim(`weekly_alerts_${due.date}`, { at: now.toISOString() }))) return 0;
  const from = addDays(due.date, -7), range = `من ${fmtDate(from, "ar")} إلى ${fmtDate(addDays(due.date, -1), "ar")}`;
  let sent = 0;
  if (incomeTo.length) {
    const st = await periodStats(from, due.date);
    const net = st.paid - st.back, floor = cfg.mailAlerts.incomeFloorWeekly;
    if (net < floor) {
      const subject = `تنبيه: دخل الأسبوع ${egp(net)} — أقل من الحد`;
      const text = `دخل الأسبوع أقل من الحد الذي حددته\n\nالمدة: ${range}\nصافي الدخل: ${egp(net)}\nالحد: ${egp(floor)}\nالفرق: ${egp(floor - net)}\nالمدفوعات المستلمة: ${egp(st.paid)}\nالمبالغ المرتجعة: ${egp(st.back)}\nالزيارات: ${st.attended}\n\nصفحة الإيرادات: ${env.appUrl()}/dashboard/money?tab=revenue`;
      const html = reportHtml(subject, [
        R.title("دخل الأسبوع أقل من الحد", range),
        R.tiles([{ label: "صافي دخل الأسبوع", value: net.toLocaleString("en-US"), unit: "جنيه", change: { dir: "down", text: `أقل من الحد بـ ${egp(floor - net)}`, good: false } }, { label: "الحد الذي حددته", value: floor.toLocaleString("en-US"), unit: "جنيه" }]),
        R.pairs([["المدفوعات المستلمة", egp(st.paid)], ["المبالغ المرتجعة", egp(st.back)], ["الزيارات", String(st.attended)]]),
        R.button("صفحة الإيرادات", `${env.appUrl()}/dashboard/money?tab=revenue`),
      ]);
      for (const e of incomeTo) await sendEmail({ to: e, subject, text, html });
      sent += incomeTo.length;
    }
  }
  if (lapsedTo.length) {
    const months = cfg.mailAlerts.lapsedMonths;
    const { newlyLapsed } = await import("./business");
    const list = await newlyLapsed(due.date, months);
    if (list.fresh.length) {
      const span = months === 1 ? "شهر" : months === 2 ? "شهرين" : months <= 10 ? `${months} أشهر` : `${months} شهرًا`;
      const subject = `مرضى انقطعوا عن الحضور: ${list.fresh.length} هذا الأسبوع`;
      const text = `مرضى أكملوا هذا الأسبوع ${span} بلا زيارة وبلا حجز قادم: ${list.fresh.length}\n\n${list.fresh.map((r) => `• ${r.name} — آخر زيارة ${fmtDate(String(r.last_visit), "ar")} (${r.visits} زيارة)`).join("\n")}\n\nإجمالي من لم يعودوا منذ ${span} أو أكثر: ${list.total}\n\nقائمة «مرضى لم يعودوا»: ${env.appUrl()}/dashboard/followup?tab=lapsed`;
      const html = reportHtml(subject, [
        R.title("مرضى انقطعوا عن الحضور", `أكملوا هذا الأسبوع ${span} بلا زيارة وبلا حجز قادم`),
        R.tiles([{ label: "هذا الأسبوع", value: String(list.fresh.length), unit: "مريض" }, { label: `كل من لم يعودوا منذ ${span} أو أكثر`, value: String(list.total), unit: "مريض" }]),
        R.table(["المريض", "آخر زيارة", "عدد الزيارات"], list.fresh.map((r) => [r.name, fmtDate(String(r.last_visit), "ar"), String(r.visits)])),
        R.button("قائمة «مرضى لم يعودوا»", `${env.appUrl()}/dashboard/followup?tab=lapsed`),
      ]);
      for (const e of lapsedTo) await sendEmail({ to: e, subject, text, html });
      sent += lapsedTo.length;
    }
  }
  return sent;
}
