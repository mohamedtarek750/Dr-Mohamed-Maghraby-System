import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { profitForYear } from "@/server/services/business";
import { cairoDate } from "@/server/lib/time";
import { L, money, cn } from "@/lib/l";

const monthName = (m: string, locale: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { month: "long", timeZone: "UTC" }).format(new Date(m + "-15T00:00:00Z"));

export default async function Profit({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ year?: string; view?: string; month?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale, "reports.profit");
  const sp = await searchParams;
  const nowY = Number(cairoDate().slice(0, 4));
  const year = /^\d{4}$/.test(sp.year ?? "") ? Number(sp.year) : nowY;
  const view = sp.view === "year" ? "year" : "month";
  const months = await profitForYear(year);
  const sel = months.find((x) => x.month === sp.month) ?? months[months.length - 1];
  const sum = (k: keyof (typeof months)[number]) => months.reduce((s, x) => s + (x[k] as number), 0);
  const Line = ({ label, v, minus, strong }: { label: string; v: number; minus?: boolean; strong?: boolean }) => (
    <div className={cn("flex justify-between border-b border-line py-3 last:border-0", strong && "text-lg font-bold")}>
      <span>{label}</span><span className={cn(minus && v > 0 && "text-err", strong && (v >= 0 ? "text-ok" : "text-err"))}>{minus && v > 0 ? "− " : ""}{money(v, locale)}</span>
    </div>
  );
  const Breakdown = ({ r }: { r: { revenue: number; refunds: number; salaries: number; fixed: number; other: number; profit: number } }) => (
    <div className="card p-4">
      <Line label={L(locale, "الإيرادات (كل المدفوعات)", "Revenue (all payments)")} v={r.revenue} />
      <Line label={L(locale, "الاسترداد", "Refunds")} v={r.refunds} minus />
      <Line label={L(locale, "المرتبات", "Salaries")} v={r.salaries} minus />
      <Line label={L(locale, "الإيجار والأقساط", "Rent & installments")} v={r.fixed} minus />
      <Line label={L(locale, "مصاريف أخرى", "Other expenses")} v={r.other} minus />
      <Line label={L(locale, "صافي الربح", "Net profit")} v={r.profit} strong />
    </div>
  );
  const max = Math.max(1, ...months.map((x) => Math.abs(x.profit)));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{L(locale, "الأرباح", "Profit")}</h1>
        <div className="flex gap-1">{[nowY - 1, nowY].map((y) => <Link key={y} href={`/dashboard/profit?year=${y}&view=${view}`} className={`btn btn-sm ${y === year ? "btn-primary" : "btn-secondary"}`}>{y}</Link>)}</div>
      </div>
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-white p-1 ring-1 ring-line">
        <Link href={`/dashboard/profit?year=${year}&view=month`} className={`btn btn-sm ${view === "month" ? "bg-crimson text-white" : "btn-ghost"}`}>{L(locale, "الربح الشهري", "Monthly profit")}</Link>
        <Link href={`/dashboard/profit?year=${year}&view=year`} className={`btn btn-sm ${view === "year" ? "bg-crimson text-white" : "btn-ghost"}`}>{L(locale, "الربح السنوي", "Yearly profit")}</Link>
      </div>
      {!months.length && <p className="text-muted">{L(locale, "لا توجد بيانات لهذه السنة.", "No data for this year.")}</p>}
      {view === "month" && sel && (
        <>
          <div className="flex gap-1 overflow-x-auto pb-1">
            {months.map((x) => <Link key={x.month} href={`/dashboard/profit?year=${year}&view=month&month=${x.month}`} className={`btn btn-sm shrink-0 ${x.month === sel.month ? "btn-primary" : "btn-secondary"}`}>{monthName(x.month, locale)}</Link>)}
          </div>
          <h2 className="font-bold">{monthName(sel.month, locale)} {year}</h2>
          <Breakdown r={sel} />
        </>
      )}
      {view === "year" && months.length > 0 && (
        <>
          <Breakdown r={{ revenue: sum("revenue"), refunds: sum("refunds"), salaries: sum("salaries"), fixed: sum("fixed"), other: sum("other"), profit: sum("profit") }} />
          <div className="card space-y-2 p-4">
            <p className="font-bold">{L(locale, "الربح كل شهر", "Profit by month")}</p>
            {months.map((x) => (
              <div key={x.month} className="grid grid-cols-[6rem_1fr_auto] items-center gap-2 text-sm">
                <span>{monthName(x.month, locale)}</span>
                <span className="h-3 rounded bg-line"><span className={`block h-3 rounded ${x.profit >= 0 ? "bg-ok" : "bg-err"}`} style={{ width: `${(Math.abs(x.profit) / max) * 100}%` }} /></span>
                <b className={x.profit >= 0 ? "text-ok" : "text-err"}>{money(x.profit, locale)}</b>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="text-xs text-muted">{L(locale, "الإيرادات من كل المدفوعات المؤكدة (أونلاين ويدوي). المصاريف تُسجَّل من صفحة «المصاريف والمرتبات».", "Revenue counts all confirmed payments. Expenses are entered on the Expenses page.")}</p>
    </div>
  );
}
