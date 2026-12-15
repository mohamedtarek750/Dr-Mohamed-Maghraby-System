import { FOLLOW_UP_SQL } from "./bookings";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { sendEmail } from "../providers/email";
import { env } from "../lib/env";
import { fmtDate } from "../lib/time";
import { csvCell } from "@/lib/csv";

const t12 = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`; };

/** Morning email to the doctor (owner accounts): today's periods, how many are booked, first visits vs follow-ups. */
export async function sendMorningDigest(date: string) {
  const owners = await db.select({ email: schema.users.email }).from(schema.users)
    .innerJoin(schema.roles, eq(schema.roles.id, schema.users.roleId))
    .where(and(eq(schema.users.kind, "staff"), eq(schema.users.active, true), eq(schema.roles.isOwner, true)));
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
  const text = `صباح الخير يا دكتور،\n\nملخص يوم ${fmtDate(date, "ar")}:\nإجمالي المرضى المؤكدين: ${total}\n\n${lines.join("\n")}${namesText}${discText}${compText}${retText}\n\nالتفاصيل: ${env.appUrl()}/dashboard`;
  for (const o of owners) await sendEmail({ to: o.email, subject: `ملخص اليوم: ${total} مريض`, text });
  return owners.length;
}

const csv = (rows: unknown[][]) => "\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\n"); // csvCell also blocks spreadsheet formulas

async function ownerEmails() {
  return (await db.select({ email: schema.users.email }).from(schema.users)
    .innerJoin(schema.roles, eq(schema.roles.id, schema.users.roleId))
    .where(and(eq(schema.users.kind, "staff"), eq(schema.users.active, true), eq(schema.roles.isOwner, true)))).map((x) => x.email);
}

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
  const to = await ownerEmails();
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
  const { alertPermissions } = await import("../auth/core");
  const staff = await db.select().from(schema.users).where(and(eq(schema.users.kind, "staff"), eq(schema.users.active, true)));
  let n = 0;
  for (const u of staff) {
    const perms = await alertPermissions(u);
    if (!perms.has("bookings.set_meeting_link")) continue;
    await sendEmail({ to: u.email, subject: `تنبيه: ${rows.length} استشارة أونلاين غدًا بدون ساعة محددة`,
      text: `هذه الاستشارات موعدها غدًا ولم تُحدَّد ساعتها بعد:\n${rows.map((r) => `• ${r.full_name} (${r.code})`).join("\n")}\n\nحدّدي الساعة من: ${env.appUrl()}/dashboard` });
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
  const { alertPermissions } = await import("../auth/core");
  const staff = await db.select().from(schema.users).where(and(eq(schema.users.kind, "staff"), eq(schema.users.active, true)));
  const text = `استشارات اليوم بمكالمة هاتفية (لا يوجد رابط فيديو، العيادة هي التي تتصل بالمريض):\n\n${rows.map((r) => `• ${r.appointment_time ? t12(r.appointment_time) : "بدون ساعة"} — ${r.full_name} — ${r.phone} (${r.code})`).join("\n")}\n\nالتفاصيل: ${env.appUrl()}/dashboard/bookings`;
  let n = 0;
  for (const u of staff) {
    const perms = await alertPermissions(u);
    if (!perms.has("bookings.set_meeting_link") || !perms.has("patients.view_contact")) continue;
    await sendEmail({ to: u.email, subject: `تنبيه: ${rows.length} مريض سنتصل به هاتفيًا اليوم`, text });
    n++;
  }
  return n;
}

/**
 * Monthly report to the doctor (owner accounts, looked up when it is sent), on the 1st for the month before:
 * visits that took place, online visits, patients who are not Egyptian and their nationalities, income and profit.
 * Sent once per month even if the daily job runs again; can be turned off by the doctor.
 */
export async function sendMonthlyReport(today: string) {
  if (!today.endsWith("-01")) return 0;
  const { getSetting } = await import("./settings");
  if (!(await getSetting("monthlyReport")).enabled) return 0;
  const [y, mo] = today.split("-").map(Number);
  const month = mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
  const markKey = `monthly_report_${month}`;
  const [done] = await db.select().from(schema.settings).where(eq(schema.settings.key, markKey));
  if (done) return 0;
  const to = await ownerEmails();
  if (!to.length) return 0;
  const from = `${month}-01`, until = today;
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
    `تقرير شهر ${month}`,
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
  for (const e of to) await sendEmail({ to: e, subject: `التقرير الشهري — ${month}`, text: lines.join("\n") });
  await db.insert(schema.settings).values({ key: markKey, value: { at: new Date().toISOString(), to: to.length } }).onConflictDoNothing();
  return to.length;
}
