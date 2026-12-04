import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { listBookings } from "@/server/services/staff-views";
import { displayStatus } from "@/server/services/bookings";
import { getClinic } from "@/server/services/clinic";
import { fmtShortDate, fmtTime12 } from "@/server/lib/time";
import { STATUS, CALL_STATUS, METHOD_NAMES } from "@/lib/status";
import { L, money } from "@/lib/l";

type SP = Record<string, string | undefined>;

export default async function Bookings({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<SP> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, "bookings.view");
  const sp = await searchParams;
  const c = await getClinic();
  const clean = (k: string, re: RegExp) => (sp[k] && re.test(sp[k]!) ? sp[k] : undefined);
  const f = {
    branchId: clean("branch", /^[0-9a-f-]{36}$/), from: clean("from", /^\d{4}-\d{2}-\d{2}$/), to: clean("to", /^\d{4}-\d{2}-\d{2}$/),
    status: clean("status", /^[a-z_]+$/), visitType: clean("vt", /^(regular|urgent|emergency)$/), source: clean("source", /^(online|staff)$/),
    method: clean("method", /^[a-z_]+$/), callStatus: clean("call", /^[a-z_]+$/), q: sp.q?.slice(0, 80), sessionId: clean("session", /^[0-9a-f-]{36}$/),
  };
  const rows = await listBookings(f);
  const activeCount = ["branch", "status", "from", "to", "vt", "source", "method", "call"].filter((k) => sp[k]).length;
  const contact = v.perms.has("patients.view_contact");
  const qs = new URLSearchParams(Object.entries(sp).filter(([, x]) => x) as [string, string][]).toString();
  const sel = (name: string, opts: [string, string][], label: string) => (
    <select name={name} defaultValue={sp[name] ?? ""} className="input" aria-label={label}><option value="">{label}</option>{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{L(locale, "الحجوزات", "Bookings")}</h1>
        {v.perms.has("bookings.export") && <a href={`/api/export/bookings?${qs}`} className="btn btn-secondary btn-sm">CSV</a>}
        {v.perms.has("reports.profit") && v.perms.has("patients.view_contact") && <a href="/api/export/backup" className="btn btn-secondary btn-sm">{locale === "ar" ? "نسخة احتياطية كاملة" : "Full backup"}</a>}
      </div>
      <form className="flex gap-2">
        <input name="q" defaultValue={sp.q} className="input min-w-0 flex-1" placeholder={L(locale, "الاسم أو الهاتف أو رقم الحجز", "Name, phone or booking code")} />
        <button className="btn btn-secondary">{L(locale, "بحث", "Search")}</button>
      </form>
      <details className="card" open={false}>
        <summary className="flex cursor-pointer list-none items-center justify-between p-3 font-semibold">
          <span>{L(locale, "الفلاتر", "Filters")}{activeCount > 0 && <span className="chip ms-2 bg-blush text-crimson">{activeCount}</span>}</span>
          <span className="text-sm text-muted">▾</span>
        </summary>
      <form className="grid gap-2 border-t border-line p-3 sm:grid-cols-4">
        <input type="hidden" name="q" defaultValue={sp.q} />
        {sel("branch", c.branches.map((b) => [b.id, locale === "en" ? b.nameEn : b.nameAr]), L(locale, "كل الفروع", "All branches"))}
        {sel("status", [["active", L(locale, "نشط", "Active")], ...Object.entries(STATUS).map(([k, x]) => [k, x[locale === "en" ? 1 : 0]] as [string, string])], L(locale, "كل الحالات", "All statuses"))}
        <input type="date" name="from" defaultValue={sp.from} className="input min-w-0" aria-label={L(locale, "من", "From")} />
        <input type="date" name="to" defaultValue={sp.to} className="input min-w-0" aria-label={L(locale, "إلى", "To")} />
        {sel("vt", [["regular", L(locale, "عادي", "Regular")], ["urgent", L(locale, "مستعجل", "Urgent")]], L(locale, "نوع الكشف", "Visit type"))}
        {sel("source", [["online", L(locale, "أونلاين", "Online")], ["staff", L(locale, "موظف", "Staff")]], L(locale, "المصدر", "Source"))}
        {v.perms.has("payments.view") && sel("method", Object.entries(METHOD_NAMES).map(([k, x]) => [k, x[locale === "en" ? 1 : 0]] as [string, string]), L(locale, "طريقة الدفع", "Payment method"))}
        {sel("call", Object.entries(CALL_STATUS).map(([k, x]) => [k, x[locale === "en" ? 1 : 0]] as [string, string]), L(locale, "حالة المكالمة", "Call status"))}
        <button className="btn btn-primary">{L(locale, "تطبيق", "Apply")}</button>
        <Link href="/dashboard/bookings" className="btn btn-ghost">{L(locale, "مسح", "Clear")}</Link>
      </form>
      </details>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>{L(locale, "الرقم", "Code")}</th><th>{L(locale, "المريض", "Patient")}</th><th>{L(locale, "الموعد", "When")}</th><th>{L(locale, "النوع", "Type")}</th><th>{L(locale, "الحالة", "Status")}</th>{v.perms.has("payments.view") && <th>{L(locale, "المدفوع", "Paid")}</th>}</tr></thead>
          <tbody>
            {rows.map(({ b, s, br, p }) => {
              const st = displayStatus(b, s.startsAt);
              return (
                <tr key={b.id}>
                  <td><Link href={`/dashboard/bookings/${b.id}`} className="btn btn-secondary btn-sm whitespace-nowrap border-crimson font-mono text-crimson" dir="ltr">{b.code}</Link></td>
                  <td><Link href={`/dashboard/bookings/${b.id}`} className="font-semibold text-crimson underline underline-offset-4">{p.fullName}</Link>{contact && <span className="block text-xs text-muted" dir="ltr">{p.phone}</span>}</td>
                  <td className="whitespace-nowrap">{fmtShortDate(s.date, locale)} · {b.visitType === "emergency" ? L(locale, "طوارئ", "Emergency") + (b.appointmentTime ? ` ${fmtTime12(b.appointmentTime, locale)}` : "") : br.isOnline ? L(locale, "أونلاين", "online") + (b.appointmentTime ? ` ${fmtTime12(b.appointmentTime, locale)}` : "") : fmtTime12(s.startTime, locale)}<span className="block text-xs text-muted">{locale === "en" ? br.nameEn : br.nameAr}</span></td>
                  <td>{b.visitType === "emergency" ? L(locale, "طوارئ", "Emergency") : b.visitType === "urgent" ? L(locale, "مستعجل", "Urgent") : L(locale, "عادي", "Regular")}{b.source === "staff" && <span className="block text-xs text-muted">{L(locale, "موظف", "staff")}</span>}</td>
                  <td><span className={`chip ${STATUS[st]?.[2]}`}>{STATUS[st]?.[locale === "en" ? 1 : 0]}</span></td>
                  {v.perms.has("payments.view") && <td>{money(b.amountPaid, locale)}</td>}
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={6} className="text-muted">{L(locale, "لا توجد نتائج.", "No results.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
