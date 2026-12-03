import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { fail } from "../lib/errors";
import { audit } from "../lib/audit";
import { addDays, cairoDate, cairoToUtc } from "../lib/time";

type Actor = { id: string; perms: Set<string> };
const need = (a: Actor, p: string) => { if (!a.perms.has(p)) fail("forbidden", 403); };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/* ---------------- Patients who did not come back ---------------- */
export async function followUpLists() {
  // visits = confirmed bookings whose period has already started; patients with an upcoming booking are excluded
  const rows = (await db.execute(sql`
    select p.id, p.full_name as name, p.phone,
      count(*) filter (where s.starts_at <= now())::int as visits,
      max(s.date) filter (where s.starts_at <= now()) as last_visit,
      bool_or(s.starts_at > now()) as has_upcoming
    from patient_profiles p
    join bookings b on b.patient_id = p.id and b.status = 'confirmed' and b.no_show_at is null
    join sessions s on s.id = b.session_id
    where p.anonymized = false
    group by p.id, p.full_name, p.phone
    having count(*) filter (where s.starts_at <= now()) > 0`)) as unknown as { id: string; name: string; phone: string; visits: number; last_visit: string; has_upcoming: boolean }[];
  const cutoff = addDays(cairoDate(), -90);
  const noUpcoming = rows.filter((r) => !r.has_upcoming);
  return {
    once: noUpcoming.filter((r) => Number(r.visits) === 1).sort((a, b) => String(b.last_visit).localeCompare(String(a.last_visit))),
    lapsed: noUpcoming.filter((r) => String(r.last_visit) < cutoff).sort((a, b) => String(a.last_visit).localeCompare(String(b.last_visit))),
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

export async function saveEmployee(a: Actor, id: string | null, v: { name: string; title: string; monthlySalary: number; startMonth: string; endMonth: string | null }) {
  need(a, "expenses.manage");
  if (!MONTH.test(v.startMonth) || (v.endMonth && !MONTH.test(v.endMonth)) || v.monthlySalary < 0) fail("invalid_input");
  if (id) await db.update(schema.employees).set(v).where(eq(schema.employees.id, id));
  else await db.insert(schema.employees).values({ ...v, createdBy: a.id });
  await audit(a.id, id ? "employee.updated" : "employee.created", "employee", id, { name: v.name });
}
export async function deleteEmployee(a: Actor, id: string) {
  need(a, "expenses.manage");
  await db.delete(schema.employees).where(eq(schema.employees.id, id));
  await audit(a.id, "employee.deleted", "employee", id);
}
export async function saveRecurring(a: Actor, id: string | null, v: { name: string; category: string; monthlyAmount: number; startMonth: string; endMonth: string | null }) {
  need(a, "expenses.manage");
  if (!MONTH.test(v.startMonth) || (v.endMonth && !MONTH.test(v.endMonth)) || v.monthlyAmount < 0) fail("invalid_input");
  if (id) await db.update(schema.recurringExpenses).set(v).where(eq(schema.recurringExpenses.id, id));
  else await db.insert(schema.recurringExpenses).values({ ...v, createdBy: a.id });
  await audit(a.id, "recurring_expense.saved", "recurring_expense", id, { name: v.name });
}
export async function deleteRecurring(a: Actor, id: string) {
  need(a, "expenses.manage");
  await db.delete(schema.recurringExpenses).where(eq(schema.recurringExpenses.id, id));
}
export async function saveExpense(a: Actor, id: string | null, v: { date: string; category: string; amount: number; note: string | null }) {
  need(a, "expenses.manage");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || v.amount < 0) fail("invalid_input");
  if (id) await db.update(schema.expenses).set(v).where(eq(schema.expenses.id, id));
  else await db.insert(schema.expenses).values({ ...v, createdBy: a.id });
  await audit(a.id, "expense.saved", "expense", id, { amount: v.amount });
}
export async function deleteExpense(a: Actor, id: string) {
  need(a, "expenses.manage");
  await db.delete(schema.expenses).where(eq(schema.expenses.id, id));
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
    const salaries = emps.filter((e) => inMonth(m, e.startMonth, e.endMonth)).reduce((s, e) => s + e.monthlySalary, 0);
    const fixed = rec.filter((r) => inMonth(m, r.startMonth, r.endMonth)).reduce((s, r) => s + r.monthlyAmount, 0);
    const other = one.filter((x) => x.date >= `${m}-01` && x.date <= lastDay(m)).reduce((s, x) => s + x.amount, 0);
    out.push({ month: m, revenue, refunds, salaries, fixed, other, profit: revenue - refunds - salaries - fixed - other });
  }
  return out;
}
