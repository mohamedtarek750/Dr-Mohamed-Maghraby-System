import { FOLLOW_UP_SQL } from "./bookings";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { sendEmail } from "../providers/email";
import { staffRecipients } from "../auth/core";
import { env } from "../lib/env";
import { addDays, cairoDate, cairoTime, cairoToUtc, fmtDate, weekdayOf } from "../lib/time";
import { csvCell } from "@/lib/csv";

const t12 = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`; };

/**
 * Morning email to the doctor (owner accounts): today's periods, how many are booked, first visits vs follow-ups.
 * Not sent on a day off (no periods and no patients) unless something was recorded the day before.
 */
export async function sendMorningDigest(date: string) {
  const owners = (await staffRecipients("morning_digest")).map((email) => ({ email }));
  if (!owners.length) return 0;
  const rows = (await db.execute(sql`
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
    order by br.name_ar, s.start_time`)) as unknown as { start_time: string; end_time: string; name_ar: string; is_online: boolean; regular: number; urgent: number; emergency: number; follow_ups: number; first_visits: number }[];
  // emergencies sit on a hidden holder row (not a period): count them separately so the total matches the names below
  const [em] = (await db.execute(sql`select count(*)::int as n from bookings b join sessions s on s.id = b.session_id
    where s.date = ${date} and s.status = 'emergency' and b.status = 'confirmed'`)) as unknown as { n: number }[];
  const emergencies = Number(em?.n ?? 0);
  const total = rows.reduce((n, r) => n + Number(r.regular) + Number(r.urgent) + Number(r.emergency), 0) + emergencies;
  const periodLines = rows.length
    ? rows.map((r) => `• ${r.name_ar}${r.is_online ? "" : ` (${t12(r.start_time)} – ${t12(r.end_time)})`}: ${Number(r.regular) + Number(r.urgent)} مريض — ${r.first_visits} كشف أول و${r.follow_ups} متابعة${Number(r.urgent) ? `، منهم ${r.urgent} مستعجل` : ""}${Number(r.emergency) ? `، و${r.emergency} طوارئ` : ""}`)
    : ["لا توجد فترات عمل اليوم."];
  const lines = emergencies ? [...periodLines, `• حالات طوارئ: ${emergencies}`] : periodLines;
  const pts = (await db.execute(sql`select br.name_ar, br.is_online, s.start_time, b.visit_type, ${FOLLOW_UP_SQL("b")} as is_follow_up, b.appointment_time, b.call_by_phone, p.full_name
    from bookings b join sessions s on s.id = b.session_id join branches br on br.id = s.branch_id join patient_profiles p on p.id = b.patient_id
    where s.date = ${date} and b.status = 'confirmed' and s.status in ('open', 'emergency')
    order by br.name_ar, s.start_time, b.appointment_time nulls last, b.visit_type, p.full_name`)) as unknown as { name_ar: string; is_online: boolean; start_time: string; visit_type: string; is_follow_up: boolean; appointment_time: string | null; call_by_phone: boolean; full_name: string }[];
  const groups = new Map<string, string[]>();
  for (const r of pts) {
    const k = r.is_online ? `${r.name_ar}` : `${r.name_ar} — ${t12(r.start_time)}`;
    const vt = r.visit_type === "urgent" ? "مستعجل" : r.visit_type === "emergency" ? "طوارئ" : "عادي";
    const extra = [r.is_follow_up ? "متابعة" : "كشف أول", r.is_online && r.appointment_time ? `الساعة ${t12(r.appointment_time)}` : "", r.call_by_phone ? "مكالمة هاتفية" : ""].filter(Boolean).join("، ");
    groups.set(k, [...(groups.get(k) ?? []), `   - ${r.full_name} (${vt}، ${extra})`]);
  }
  const namesText = pts.length ? `\n\nأسماء المرضى:\n${[...groups].map(([k, v]) => `${k}:\n${v.join("\n")}`).join("\n\n")}` : "";
  // bookings recorded yesterday at less than their price (staff changed the amount)
  const disc = (await db.execute(sql`select b.code, p.full_name, b.price, b.amount_paid, coalesce(u.name, '') as by_name
    from bookings b join patient_profiles p on p.id = b.patient_id left join users u on u.id = b.created_by
    where b.status = 'confirmed' and b.amount_paid < b.price and b.source = 'staff'
      and (b.confirmed_at at time zone 'Africa/Cairo')::date = (${date}::date - 1) order by b.confirmed_at`)) as unknown as { code: string; full_name: string; price: number; amount_paid: number; by_name: string }[];
  const discText = disc.length
    ? `\n\nحجوزات بخصم أمس: ${disc.length} — إجمالي الخصم ${disc.reduce((n, d) => n + Number(d.price) - Number(d.amount_paid), 0)} جنيه\n${disc.map((d) => `• ${d.code} — ${d.full_name}: دفع ${d.amount_paid} من ${d.price}${d.by_name ? ` (سجّلها ${d.by_name})` : ""}`).join("\n")}`
    : "";
  // courtesy visits recorded yesterday: no money, listed so the doctor knows who was let in free and by whom
  const comps = (await db.execute(sql`select b.code, p.full_name, coalesce(b.internal_notes, '') as note, coalesce(u.name, '') as by_name
    from audit_log a join bookings b on b.id::text = a.entity_id join patient_profiles p on p.id = b.patient_id left join users u on u.id = a.actor_id
    where a.action = 'booking.complimentary' and (a.data->>'on')::boolean and b.complimentary
      and (a.created_at at time zone 'Africa/Cairo')::date = (${date}::date - 1) order by a.created_at`)) as unknown as { code: string; full_name: string; note: string; by_name: string }[];
  const compText = comps.length
    ? `\n\nمجاملات سُجّلت أمس (بدون مقابل، غير محسوبة في الإيراد): ${comps.length}\n${comps.map((c) => `• ${c.code} — ${c.full_name}${c.by_name ? ` (سجّلها ${c.by_name})` : ""}${/^مجاملة: /.test(c.note) ? ` — ${c.note.split("\n")[0].slice(8)}` : ""}`).join("\n")}`
    : "";
  const rets = (await db.execute(sql`select b.code, p.full_name, r.amount, r.method, coalesce(u.name, '') as by_name
    from refunds r join bookings b on b.id = r.booking_id join patient_profiles p on p.id = b.patient_id left join users u on u.id = r.approved_by
    where r.status = 'sent' and (r.sent_at at time zone 'Africa/Cairo')::date = (${date}::date - 1) order by r.sent_at`)) as unknown as { code: string; full_name: string; amount: number; method: string | null; by_name: string }[];
  const retText = rets.length
    ? `\n\nمبالغ أُرجعت للمرضى أمس: ${rets.length} — الإجمالي ${rets.reduce((n, r) => n + Number(r.amount), 0)} جنيه\n${rets.map((r) => `• ${r.code} — ${r.full_name}: ${r.amount} جنيه${r.method ? ` (${r.method})` : ""}${r.by_name ? ` — ${r.by_name}` : ""}`).join("\n")}`
    : "";
  // a day with no periods, no patients and nothing recorded yesterday (the weekly days off, a rest week): no e-mail
  const dayOff = !rows.length && !total;
  if (dayOff && !disc.length && !comps.length && !rets.length) return 0;
  const text = `صباح الخير يا دكتور،\n\nملخص يوم ${fmtDate(date, "ar")}:\nإجمالي المرضى المؤكدين: ${total}\n\n${lines.join("\n")}${namesText}${discText}${compText}${retText}\n\nالتفاصيل: ${env.appUrl()}/dashboard`;
  for (const o of owners) await sendEmail({ to: o.email, subject: dayOff ? "لا فترات عمل اليوم — ما سُجّل أمس" : `ملخص اليوم: ${total} مريض`, text });
  return owners.length;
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

/**
 * Monthly report to the doctor (owner accounts, looked up when it is sent), on the 1st for the month before
 * (or on one of the four days after it, when the job did not run on the 1st, so a missed morning does not lose the month):
 * visits that took place, online visits, patients who are not Egyptian and their nationalities, income and profit.
 * Sent once per month even if the daily job runs again; can be turned off by the doctor.
 */
export async function sendMonthlyReport(today: string) {
  if (Number(today.slice(8, 10)) > 5) return 0;
  const { getSettings } = await import("./settings");
  const cfg = await getSettings(["monthlyReport", "weeklyDigest"]);
  if (!cfg.monthlyReport.enabled) return 0;
  // chosen to arrive inside the weekly summary instead (only while that summary is on; otherwise the 1st stays)
  const insideWeekly = cfg.monthlyReport.mode === "with_weekly" && cfg.weeklyDigest.enabled;
  const [y, mo] = today.split("-").map(Number);
  const month = mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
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
  const monthName = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${month}-15T12:00:00Z`));
  const visits = (await db.execute(sql`
    select b.visit_type, br.is_online, ${FOLLOW_UP_SQL("b")} as follow, br.name_ar as branch, b.patient_id, b.nationality
    from bookings b join sessions s on s.id = b.session_id join branches br on br.id = s.branch_id
    where b.status = 'confirmed' and b.no_show_at is null and s.status <> 'cancelled' and s.date >= ${from} and s.date < ${until} and s.starts_at <= now()`)) as unknown as
    { visit_type: string; is_online: boolean; follow: boolean; branch: string; patient_id: string; nationality: string | null }[];
  const missed = (await db.execute(sql`select count(*)::int as n from bookings b join sessions s on s.id = b.session_id
    where b.no_show_at is not null and s.date >= ${from} and s.date < ${until}`)) as unknown as { n: number }[];
  const { countryName } = await import("@/lib/countries");
  const foreign = new Map<string, Set<string>>();
  for (const v of visits) if (v.nationality && v.nationality !== "EG") (foreign.get(v.nationality) ?? foreign.set(v.nationality, new Set()).get(v.nationality)!).add(v.patient_id);
  const byBranch = new Map<string, number>();
  for (const v of visits) byBranch.set(v.branch, (byBranch.get(v.branch) ?? 0) + 1);
  const { profitForYear } = await import("./business");
  const p = (await profitForYear(Number(month.slice(0, 4)))).find((x) => x.month === month);
  const egp = (n: number) => `${n.toLocaleString("en-US")} جنيه`;
  const n = (k: string) => visits.filter((v) => v.visit_type === k).length;
  const lines = [
    `تقرير شهر ${monthName}`,
    "",
    `الحالات التي تم الكشف عليها: ${visits.length}`,
    `• كشف أول: ${visits.filter((v) => !v.follow).length} — متابعة: ${visits.filter((v) => v.follow).length}`,
    `• عادي: ${n("regular")} — مستعجل: ${n("urgent")} — طوارئ: ${n("emergency")}`,
    ...[...byBranch].map(([b, c]) => `• ${b}: ${c}`),
    `• حجزوا ولم يحضروا: ${Number(missed[0]?.n ?? 0)}`,
    "",
    `الاستشارات الأونلاين: ${visits.filter((v) => v.is_online).length}`,
    "",
    `مرضى غير مصريين: ${[...foreign.values()].reduce((s, x) => s + x.size, 0)}`,
    ...[...foreign].sort((a, b) => b[1].size - a[1].size).map(([c, s]) => `• ${countryName(c, "ar")}: ${s.size}`),
    "",
    `الإيرادات: ${egp(p?.revenue ?? 0)}`,
    `المبالغ المرتجعة: ${egp(p?.refunds ?? 0)}`,
    `المرتبات: ${egp(p?.salaries ?? 0)} — الإيجار والأقساط: ${egp(p?.fixed ?? 0)} — مصاريف أخرى: ${egp(p?.other ?? 0)}`,
    `صافي الربح: ${egp(p?.profit ?? 0)}`,
    "",
    `التفاصيل في لوحة التحكم: ${env.appUrl()}/dashboard/profit`,
  ];
  for (const e of to) await sendEmail({ to: e, subject: `التقرير الشهري — ${monthName}`, text: lines.join("\n") });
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

type Sections = Record<import("./settings").DigestSection, boolean>;
const egp = (n: number) => `${n.toLocaleString("en-US")} جنيه`;

function statLines(st: Awaited<ReturnType<typeof periodStats>>, on: Sections) {
  const out: string[] = [];
  if (on.visits) out.push("الزيارات", `• حضر: ${st.attended} — كشف أول: ${st.first}، متابعة: ${st.follow}`, `• عادي: ${st.regular} — مستعجل: ${st.urgent} — طوارئ: ${st.emergency}`, ...st.byBranch.map(([b, c]) => `• ${b}: ${c}`), "");
  if (on.absent) out.push("الغياب", `• حجزوا ولم يحضروا: ${st.missed}`, "");
  if (on.money) out.push("الدخل", `• المدفوعات المستلمة: ${egp(st.paid)}`, `• المبالغ المرتجعة: ${egp(st.back)}`, `• الصافي: ${egp(st.paid - st.back)}`, ...(st.courtesy ? [`• زيارات مجاملة بلا مقابل: ${st.courtesy}`] : []), "");
  if (on.progress) out.push("تقييم التحسّن (إجابات المرضى قبل زياراتهم)",
    ...(st.answered ? [`• أجاب: ${st.answered}${st.avgBetter != null ? ` — متوسط التحسّن: ${st.avgBetter}%` : ""}`, `• قالوا إنهم أسوأ: ${st.worse.length}${st.worse.length ? ` — ${st.worse.join("، ")}` : ""}`] : ["• لا توجد إجابات في هذه المدة."]), "");
  return out;
}

/** The moment the summary last fell due: the chosen weekday and hour (Cairo), at or before `now`. */
export function weeklyDue(day: number, hour: number, now: Date) {
  const today = cairoDate(now);
  let back = (weekdayOf(today) - day + 7) % 7;
  if (back === 0 && Number(cairoTime(now).slice(0, 2)) < hour) back = 7;
  const date = addDays(today, -back);
  return { date, at: cairoToUtc(date, `${String(hour).padStart(2, "0")}:00`) };
}

/** The text of the weekly summary due on `due` (covering the seven days before it), with or without the four-week part. */
export async function weeklyDigestText(due: string, on: Sections, fourWeeks: boolean) {
  const from = addDays(due, -7);
  const week = await periodStats(from, due);
  const lines = [`الملخص الأسبوعي: من ${fmtDate(from, "ar")} إلى ${fmtDate(addDays(due, -1), "ar")}`, "", ...statLines(week, on)];
  if (on.upcoming) {
    const next = (await db.execute(sql`select s.date::text as date, br.name_ar, count(*)::int as n
      from bookings b join sessions s on s.id = b.session_id join branches br on br.id = s.branch_id
      where b.status = 'confirmed' and s.status <> 'cancelled' and s.date >= ${due} and s.date < ${addDays(due, 7)}
      group by s.date, br.name_ar order by s.date, br.name_ar`)) as unknown as { date: string; name_ar: string; n: number }[];
    lines.push("الأسبوع القادم", `• حجوزات مؤكدة حتى الآن: ${next.reduce((n, r) => n + Number(r.n), 0)}`, ...next.map((r) => `• ${fmtDate(r.date, "ar")} — ${r.name_ar}: ${r.n}`), "");
  }
  // a closed clinic (a holiday): nothing happened in the week and nothing is booked for the next one
  const [ahead] = (await db.execute(sql`select count(*)::int as n from bookings b join sessions s on s.id = b.session_id
    where b.status = 'confirmed' and s.status <> 'cancelled' and s.date >= ${due} and s.date < ${addDays(due, 7)}`)) as unknown as { n: number }[];
  const nothing = !week.attended && !week.missed && !week.paid && !week.back && !week.courtesy && !week.answered && !Number(ahead?.n ?? 0);
  if (fourWeeks) {
    const f4 = addDays(due, -28);
    lines.push("────────", `آخر أربعة أسابيع: من ${fmtDate(f4, "ar")} إلى ${fmtDate(addDays(due, -1), "ar")}`, "", ...statLines(await periodStats(f4, due), on));
    if (on.money) lines.push("صافي الربح بعد المرتبات والمصاريف يُحسب بالشهر الميلادي، وتجده في صفحة «الأرباح».", "");
  }
  lines.push(`لتغيير محتوى هذا الملخص أو موعده أو إيقافه: ${env.appUrl()}/dashboard/clinic`);
  return { text: lines.join("\n"), attended: week.attended, nothing };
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
  const [claimed] = await db.insert(schema.settings).values({ key: `weekly_digest_${due.date}`, value: { at: now.toISOString(), to: to.length } }).onConflictDoNothing().returning();
  if (!claimed) return 0; // this week's summary already went out
  const on = { ...DEFAULTS.weeklyDigest.sections, ...w.sections };
  const monthlyToo = cfg.monthlyReport.enabled && cfg.monthlyReport.mode === "with_weekly" ? new Set(await staffRecipients("monthly_report")) : new Set<string>();
  const plain = await weeklyDigestText(due.date, on, false);
  const full = monthlyToo.size ? await weeklyDigestText(due.date, on, true) : plain;
  // an empty week goes only to those who also read the last four weeks in it
  const readers = plain.nothing ? to.filter((e) => monthlyToo.has(e)) : to;
  for (const e of readers) await sendEmail({ to: e, subject: `الملخص الأسبوعي: ${plain.attended} زيارة`, text: (monthlyToo.has(e) ? full : plain).text });
  return readers.length;
}
