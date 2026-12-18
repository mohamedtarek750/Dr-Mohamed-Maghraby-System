import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { fail } from "../lib/errors";
import { audit } from "../lib/audit";
import { addDays, cairoDate, cairoToUtc, monthsBefore } from "../lib/time";
import { getSetting } from "./settings";

type Actor = { id: string; perms: Set<string> };
const need = (a: Actor, p: string) => { if (!a.perms.has(p)) fail("forbidden", 403); };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/* ---------------- Patients who did not come back ---------------- */
type Returning = { id: string; name: string; phone: string; visits: number; last_visit: string; has_upcoming: boolean };
/** Every patient who has visited at least once: visits so far, the last one, and whether a booking is still ahead. */
async function visitedPatients() {
  // visits = confirmed bookings whose period has already started
  return (await db.execute(sql`
    select p.id, p.full_name as name, p.phone,
      count(*) filter (where s.starts_at <= now())::int as visits,
      max(s.date) filter (where s.starts_at <= now()) as last_visit,
      bool_or(s.starts_at > now()) as has_upcoming
    from patient_profiles p
    join bookings b on b.patient_id = p.id and b.status = 'confirmed' and b.no_show_at is null
    join sessions s on s.id = b.session_id
    where p.anonymized = false
    group by p.id, p.full_name, p.phone
    having count(*) filter (where s.starts_at <= now()) > 0`)) as unknown as Returning[];
}
/**
 * Patients to follow up: those who came once only, and those whose last visit is older than the number of months
 * the doctor set (clinic setting `mailAlerts.lapsedMonths`). Patients with an upcoming booking are left out.
 */
export async function followUpLists() {
  const months = (await getSetting("mailAlerts")).lapsedMonths;
  const cutoff = monthsBefore(cairoDate(), months);
  const noUpcoming = (await visitedPatients()).filter((r) => !r.has_upcoming);
  return {
    months,
    once: noUpcoming.filter((r) => Number(r.visits) === 1).sort((a, b) => String(b.last_visit).localeCompare(String(a.last_visit))),
    lapsed: noUpcoming.filter((r) => String(r.last_visit) < cutoff).sort((a, b) => String(a.last_visit).localeCompare(String(b.last_visit))),
  };
}
/**
 * Patients whose return date (set by the doctor at their last visit) has come or comes within `ahead` days, and who
 * have no booking ahead of them. A patient who came again after that visit is no longer listed.
 */
export async function returnsDue(ahead = 7, today = cairoDate()) {
  const rows = (await db.execute(sql`
    select distinct on (p.id) p.id, p.full_name as name, p.phone, b.return_by::text as return_by, s.date::text as visit_date
    from bookings b join sessions s on s.id = b.session_id join patient_profiles p on p.id = b.patient_id
    where b.status = 'confirmed' and b.no_show_at is null and s.starts_at <= now() and p.anonymized = false
    order by p.id, s.starts_at desc`)) as unknown as { id: string; name: string; phone: string; return_by: string | null; visit_date: string }[];
  const upcoming = new Set((await visitedPatients()).filter((r) => r.has_upcoming).map((r) => r.id));
  const limit = addDays(today, ahead);
  return rows.filter((r) => r.return_by && r.return_by <= limit && !upcoming.has(r.id))
    .map((r) => ({ id: r.id, name: r.name, phone: r.phone, returnBy: r.return_by!, visitDate: r.visit_date, late: r.return_by! < today }))
    .sort((a, b) => a.returnBy.localeCompare(b.returnBy));
}
/** For the weekly e-mail due on `due`: who crossed `months` without a visit in the seven days before it, and how many are past it in all. */
export async function newlyLapsed(due: string, months: number) {
  const noUpcoming = (await visitedPatients()).filter((r) => !r.has_upcoming);
  const now = monthsBefore(due, months), weekAgo = monthsBefore(addDays(due, -7), months);
  return {
    fresh: noUpcoming.filter((r) => String(r.last_visit) < now && String(r.last_visit) >= weekAgo).sort((a, b) => String(a.last_visit).localeCompare(String(b.last_visit))),
    total: noUpcoming.filter((r) => String(r.last_visit) < now).length,
  };
}

/* ---------------- Patients by country of residence ---------------- */
export async function patientsByCountry() {
  // clinic visits are in Egypt; online consultations use the residence the patient declared
  const rows = (await db.execute(sql`
    select coalesce(b.residence_country, 'EG') as country, count(distinct b.patient_id)::int as patients, count(*)::int as bookings
    from bookings b where b.status in ('confirmed','refund_pending','refunded') or b.amount_paid > 0
    group by 1 order by 2 desc`)) as unknown as { country: string; patients: number; bookings: number }[];
  return rows.map((r) => ({ country: r.country, patients: Number(r.patients), bookings: Number(r.bookings) }));
}

/* ---------------- Employees & expenses ---------------- */
export async function listMoney() {
  const [emps, rec, one] = await Promise.all([
    db.select().from(schema.employees).orderBy(schema.employees.createdAt),
    db.select().from(schema.recurringExpenses).orderBy(schema.recurringExpenses.createdAt),
    db.select().from(schema.expenses).orderBy(desc(schema.expenses.date)).limit(300),
  ]);
  return { emps, rec, one };
}

type History = { from: string; amount: number }[];
/** A changed monthly amount counts from this month on; months already passed keep what was paid then. */
function nextHistory(old: { amount: number; startMonth: string; history: History } | null, amount: number, startMonth: string): History {
  if (!old || old.amount === amount) return old?.history ?? [];
  const from = [cairoDate().slice(0, 7), startMonth].sort()[1];
  const h = old.history.length ? old.history : [{ from: old.startMonth, amount: old.amount }];
  return [...h.filter((x) => x.from < from), { from, amount }];
}
/** The amount of a month: the last change that started on or before it (or the current amount if it never changed). */
export function amountIn(m: string, current: number, history: History) {
  let v: number | null = null;
  for (const x of [...history].sort((a, b) => a.from.localeCompare(b.from))) if (x.from <= m) v = x.amount;
  return v ?? (history.length ? [...history].sort((a, b) => a.from.localeCompare(b.from))[0].amount : current);
}

export async function saveEmployee(a: Actor, id: string | null, v: { name: string; title: string; monthlySalary: number; startMonth: string; endMonth: string | null }) {
  need(a, "expenses.manage");
  if (!MONTH.test(v.startMonth) || (v.endMonth && !MONTH.test(v.endMonth)) || v.monthlySalary < 0) fail("invalid_input");
  if (id) {
    const [old] = await db.select().from(schema.employees).where(eq(schema.employees.id, id));
    if (!old) fail("not_found", 404);
    const amountHistory = nextHistory({ amount: old!.monthlySalary, startMonth: old!.startMonth, history: old!.amountHistory }, v.monthlySalary, v.startMonth);
    await db.update(schema.employees).set({ ...v, amountHistory }).where(eq(schema.employees.id, id));
    await audit(a.id, "employee.updated", "employee", id, { name: v.name, from: old!.monthlySalary, to: v.monthlySalary });
  } else {
    await db.insert(schema.employees).values({ ...v, createdBy: a.id });
    await audit(a.id, "employee.created", "employee", null, { name: v.name, salary: v.monthlySalary });
  }
}
export async function deleteEmployee(a: Actor, id: string) {
  need(a, "expenses.manage");
  const [old] = await db.delete(schema.employees).where(eq(schema.employees.id, id)).returning();
  await audit(a.id, "employee.deleted", "employee", id, old ? { name: old.name, salary: old.monthlySalary, startMonth: old.startMonth, endMonth: old.endMonth } : undefined);
}
export async function saveRecurring(a: Actor, id: string | null, v: { name: string; category: string; monthlyAmount: number; startMonth: string; endMonth: string | null }) {
  need(a, "expenses.manage");
  if (!MONTH.test(v.startMonth) || (v.endMonth && !MONTH.test(v.endMonth)) || v.monthlyAmount < 0) fail("invalid_input");
  if (id) {
    const [old] = await db.select().from(schema.recurringExpenses).where(eq(schema.recurringExpenses.id, id));
    if (!old) fail("not_found", 404);
    const amountHistory = nextHistory({ amount: old!.monthlyAmount, startMonth: old!.startMonth, history: old!.amountHistory }, v.monthlyAmount, v.startMonth);
    await db.update(schema.recurringExpenses).set({ ...v, amountHistory }).where(eq(schema.recurringExpenses.id, id));
  } else await db.insert(schema.recurringExpenses).values({ ...v, createdBy: a.id });
  await audit(a.id, "recurring_expense.saved", "recurring_expense", id, { name: v.name, amount: v.monthlyAmount });
}
export async function deleteRecurring(a: Actor, id: string) {
  need(a, "expenses.manage");
  const [old] = await db.delete(schema.recurringExpenses).where(eq(schema.recurringExpenses.id, id)).returning();
  await audit(a.id, "recurring_expense.deleted", "recurring_expense", id, old ? { name: old.name, amount: old.monthlyAmount } : undefined);
}
export async function saveExpense(a: Actor, id: string | null, v: { date: string; category: string; amount: number; note: string | null }) {
  need(a, "expenses.manage");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || v.amount < 0) fail("invalid_input");
  if (id) {
    const [old] = await db.select().from(schema.expenses).where(eq(schema.expenses.id, id));
    await db.update(schema.expenses).set(v).where(eq(schema.expenses.id, id));
    await audit(a.id, "expense.saved", "expense", id, { amount: v.amount, was: old?.amount, date: v.date });
  } else {
    await db.insert(schema.expenses).values({ ...v, createdBy: a.id });
    await audit(a.id, "expense.saved", "expense", null, { amount: v.amount, date: v.date });
  }
}
export async function deleteExpense(a: Actor, id: string) {
  need(a, "expenses.manage");
  const [old] = await db.delete(schema.expenses).where(eq(schema.expenses.id, id)).returning();
  await audit(a.id, "expense.deleted", "expense", id, old ? { amount: old.amount, date: old.date, category: old.category, note: old.note } : undefined);
}

/* ---------------- Profit ---------------- */
const inMonth = (m: string, start: string, end: string | null) => m >= start && (!end || m <= end);
const lastDay = (m: string) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };

export type MonthProfit = { month: string; revenue: number; refunds: number; salaries: number; fixed: number; other: number; profit: number };

export async function profitForYear(year: number): Promise<MonthProfit[]> {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const start = cairoToUtc(from, "00:00"), end = cairoToUtc(`${year + 1}-01-01`, "00:00");
  const pays = (await db.execute(sql`select to_char(processed_at at time zone 'Africa/Cairo', 'YYYY-MM') as m, sum(amount)::int as v
    from payments where status = 'succeeded' and processed_at >= ${start.toISOString()}::timestamptz and processed_at < ${end.toISOString()}::timestamptz group by 1`)) as unknown as { m: string; v: number }[];
  const refs = (await db.execute(sql`select to_char(sent_at at time zone 'Africa/Cairo', 'YYYY-MM') as m, sum(amount)::int as v
    from refunds where status = 'sent' and sent_at >= ${start.toISOString()}::timestamptz and sent_at < ${end.toISOString()}::timestamptz group by 1`)) as unknown as { m: string; v: number }[];
  const emps = await db.select().from(schema.employees);
  const rec = await db.select().from(schema.recurringExpenses);
  const one = await db.select().from(schema.expenses).where(and(gte(schema.expenses.date, from), lte(schema.expenses.date, to)));
  const nowMonth = cairoDate().slice(0, 7);
  const out: MonthProfit[] = [];
  for (let i = 1; i <= 12; i++) {
    const m = `${year}-${String(i).padStart(2, "0")}`;
    if (m > nowMonth) break;
    const revenue = Number(pays.find((x) => x.m === m)?.v ?? 0);
    const refunds = Number(refs.find((x) => x.m === m)?.v ?? 0);
    const salaries = emps.filter((e) => inMonth(m, e.startMonth, e.endMonth)).reduce((s, e) => s + amountIn(m, e.monthlySalary, e.amountHistory), 0);
    const fixed = rec.filter((r) => inMonth(m, r.startMonth, r.endMonth)).reduce((s, r) => s + amountIn(m, r.monthlyAmount, r.amountHistory), 0);
    const other = one.filter((x) => x.date >= `${m}-01` && x.date <= lastDay(m)).reduce((s, x) => s + x.amount, 0);
    out.push({ month: m, revenue, refunds, salaries, fixed, other, profit: revenue - refunds - salaries - fixed - other });
  }
  return out;
}
