import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { listMoney } from "@/server/services/business";
import { ExpensesManager } from "@/components/dash/expenses-manager";
import { L } from "@/lib/l";

export default async function Expenses({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale, "expenses.manage");
  const { emps, rec, one } = await listMoney();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "المصاريف والمرتبات", "Expenses and salaries")}</h1>
        <p className="text-sm text-muted">{L(locale, "سجّل هنا الموظفين ومرتباتهم والإيجار والأقساط وأي مصروف آخر، ليحسب النظام ربح العيادة.", "Record staff, salaries, rent, installments and other expenses so the clinic's profit can be calculated.")}</p>
      </div>
      <ExpensesManager emps={emps.map((e) => ({ id: e.id, name: e.name, title: e.title, monthlySalary: e.monthlySalary, startMonth: e.startMonth, endMonth: e.endMonth }))}
        rec={rec.map((r) => ({ id: r.id, name: r.name, category: r.category, monthlyAmount: r.monthlyAmount, startMonth: r.startMonth, endMonth: r.endMonth }))}
        one={one.map((x) => ({ id: x.id, date: x.date, category: x.category, amount: x.amount, note: x.note }))} />
    </div>
  );
}
