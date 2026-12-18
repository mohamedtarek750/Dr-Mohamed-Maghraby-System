import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { financeReport } from "@/server/services/admin";
import { addDays, cairoDate, fmtShortDate } from "@/server/lib/time";
import { AutoForm } from "@/components/dash/auto-form";
import { Section } from "@/components/dash/kit";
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
  const max = Math.max(1, ...r.daily.map(([, x]) => x));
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
        <h1 className="text-2xl font-bold">{L(locale, "الإيرادات", "Revenue")}</h1>
        <AutoForm className="flex flex-wrap gap-2">
          <label className="text-sm font-semibold">{L(locale, "من يوم", "From")}<input type="date" name="from" defaultValue={from} className="input mt-1 block" /></label>
          <label className="text-sm font-semibold">{L(locale, "إلى يوم", "To")}<input type="date" name="to" defaultValue={to} className="input mt-1 block" /></label>
          {v.perms.has("reports.export") && <a className="btn btn-secondary self-end" href={`/api/export/finance?from=${from}&to=${to}`}>{L(locale, "تنزيل ملف إكسل", "Download for Excel")}</a>}
        </AutoForm>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><p className="text-sm text-muted">{L(locale, "الإجمالي", "Total")}</p><p className="text-2xl font-bold">{money(r.total, locale)}</p><p className="text-xs text-muted">{r.count} {L(locale, "دفعة", "payments")}</p></div>
        <div className="card p-4"><p className="text-sm text-muted">{L(locale, "المسترد", "Refunded")}</p><p className="text-2xl font-bold">{money(r.refunds, locale)}</p></div>
        <div className="card p-4"><p className="text-sm text-muted">{L(locale, "الصافي", "Net")}</p><p className="text-2xl font-bold">{money(r.total - r.refunds, locale)}</p></div>
      </div>
      {r.courtesy.length > 0 && (
        <Section title={L(locale, `مجاملات في هذه المدة: ${r.courtesy.length}`, `Courtesy visits in this period: ${r.courtesy.length}`)}>
          <p className="mb-2 text-sm text-muted">{L(locale, "كشوف بدون مقابل. غير محسوبة في الإجمالي ولا في أي رقم في هذه الصفحة.", "Visits at no charge. Not counted in the total or in any number on this page.")}</p>
          <ul className="divide-y divide-line text-sm">
            {r.courtesy.map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 py-1.5">
                <a href={`/${locale}/dashboard/bookings/${c.id}`} className="font-semibold text-crimson underline">{c.patient}</a>
                <span className="text-muted">{fmtShortDate(c.date, locale)} · {locale === "en" ? c.brEn : c.br}{c.by ? ` · ${L(locale, "سجّلها", "by")} ${c.by}` : ""}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title={L(locale, "يوميًا", "Daily")}>
        <div className="flex h-40 items-end gap-0.5 overflow-x-auto" role="img" aria-label={L(locale, "رسم الإيرادات اليومية", "Daily revenue chart")}>
          {r.daily.map(([d, x]) => (
            <div key={d} className="group relative flex min-w-[10px] flex-1 flex-col justify-end" title={`${d}: ${x}`}>
              <div className="rounded-t bg-crimson/80 group-hover:bg-crimson" style={{ height: `${(x / max) * 100}%`, minHeight: x ? 2 : 0 }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted"><span>{fmtShortDate(from, locale)}</span><span>{fmtShortDate(to, locale)}</span></div>
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Breakdown title={L(locale, "دفع إلكتروني أم سجّله الفريق", "Paid online or recorded by the team")} rows={r.byChannel} fmt={(k) => (k === "gateway" ? L(locale, "دفع إلكتروني من الموقع", "Paid online on the site") : L(locale, "سجّله الفريق (نقدي أو تحويل)", "Recorded by the team (cash or transfer)"))} />
        <Breakdown title={L(locale, "حسب طريقة الدفع", "By payment method")} rows={r.byMethod} fmt={(k) => methodName(k, locale)} />
        <Breakdown title={L(locale, "حسب الفرع", "By branch")} rows={r.byBranch} fmt={(k) => k.split("|")[locale === "en" ? 1 : 0]} />
        <Breakdown title={L(locale, "حسب نوع الكشف", "By visit type")} rows={r.byVisitType} fmt={(k) => (k === "emergency" ? L(locale, "طوارئ", "Emergency") : k === "urgent" ? L(locale, "مستعجل", "Urgent") : L(locale, "عادي", "Regular"))} />
        <Breakdown title={L(locale, "حسب من سجّل الدفعة", "By who recorded it")} rows={r.byStaff} fmt={(k) => (k === "gateway" ? L(locale, "البوابة (تلقائي)", "Gateway (automatic)") : k)} />
      </div>
    </div>
  );
}
