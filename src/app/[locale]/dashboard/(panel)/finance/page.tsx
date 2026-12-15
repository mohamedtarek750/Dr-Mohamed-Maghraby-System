import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { financeReport } from "@/server/services/admin";
import { addDays, cairoDate } from "@/server/lib/time";
import { AutoForm } from "@/components/dash/auto-form";
import { Section } from "@/components/dash/kit";
import { RevenueChart } from "@/components/dash/revenue-chart";
import { methodName } from "@/lib/status";
import { L, money } from "@/lib/l";
import { audit } from "@/server/lib/audit";

export default async function Finance({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, "reports.financial");
  const sp = await searchParams;
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const to = sp.to && re.test(sp.to) ? sp.to : cairoDate();
  const from = sp.from && re.test(sp.from) ? sp.from : addDays(to, -29);
  const r = await financeReport(from, to);
  await audit(v.user.id, "report.financial_viewed", "report", null, { from, to });
  const Breakdown = ({ title, rows, fmt }: { title: string; rows: [string, number][]; fmt: (k: string) => string }) => (
    <Section title={title}>
      <ul className="space-y-1.5 text-sm">
        {rows.map(([k, x]) => (
          <li key={k}>
            <div className="flex justify-between"><span>{fmt(k)}</span><b>{money(x, locale)}</b></div>
            <div className="mt-1 h-1.5 rounded bg-line"><div className="h-1.5 rounded bg-crimson" style={{ width: `${(x / Math.max(1, r.total)) * 100}%` }} /></div>
          </li>
        ))}
        {!rows.length && <li className="text-muted">—</li>}
      </ul>
    </Section>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-2xl font-bold">{L(locale, "المالية", "Finance")}</h1>
        <AutoForm className="flex flex-wrap gap-2">
          <input type="date" name="from" defaultValue={from} className="input" aria-label={L(locale, "من", "From")} />
          <input type="date" name="to" defaultValue={to} className="input" aria-label={L(locale, "إلى", "To")} />
          {v.perms.has("reports.export") && <a className="btn btn-secondary" href={`/api/export/finance?from=${from}&to=${to}`}>CSV</a>}
        </AutoForm>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><p className="text-sm text-muted">{L(locale, "الإجمالي", "Total")}</p><p className="text-2xl font-bold">{money(r.total, locale)}</p><p className="text-xs text-muted">{r.count} {L(locale, "دفعة", "payments")}</p></div>
        <div className="card p-4"><p className="text-sm text-muted">{L(locale, "المسترد", "Refunded")}</p><p className="text-2xl font-bold">{money(r.refunds, locale)}</p></div>
        <div className="card p-4"><p className="text-sm text-muted">{L(locale, "الصافي", "Net")}</p><p className="text-2xl font-bold">{money(r.total - r.refunds, locale)}</p></div>
      </div>
      <Section title={L(locale, "الإيرادات خلال المدة", "Revenue over time")}>
        <RevenueChart key={`${from}:${to}`} daily={r.daily} />
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Breakdown title={L(locale, "البوابة مقابل اليدوي", "Gateway vs manual")} rows={r.byChannel} fmt={(k) => (k === "gateway" ? L(locale, "بوابة الدفع", "Gateway") : L(locale, "يدوي", "Manual"))} />
        <Breakdown title={L(locale, "حسب طريقة الدفع", "By payment method")} rows={r.byMethod} fmt={(k) => methodName(k, locale)} />
        <Breakdown title={L(locale, "حسب الفرع", "By branch")} rows={r.byBranch} fmt={(k) => k.split("|")[locale === "en" ? 1 : 0]} />
        <Breakdown title={L(locale, "حسب نوع الكشف", "By visit type")} rows={r.byVisitType} fmt={(k) => (k === "emergency" ? L(locale, "طوارئ", "Emergency") : k === "urgent" ? L(locale, "مستعجل", "Urgent") : L(locale, "عادي", "Regular"))} />
        <Breakdown title={L(locale, "حسب من سجّل الدفعة", "By who recorded it")} rows={r.byStaff} fmt={(k) => (k === "gateway" ? L(locale, "البوابة (تلقائي)", "Gateway (automatic)") : k)} />
      </div>
    </div>
  );
}
