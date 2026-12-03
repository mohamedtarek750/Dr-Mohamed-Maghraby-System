import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { patientsByCountry } from "@/server/services/business";
import { countryName } from "@/lib/countries";
import { CountryPicker } from "@/components/dash/country-picker";
import { L } from "@/lib/l";

export default async function Countries({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale, "reports.countries");
  const rows = await patientsByCountry();
  const egypt = rows.find((r) => r.country === "EG")?.patients ?? 0;
  const abroad = rows.filter((r) => r.country !== "EG").reduce((s, r) => s + r.patients, 0);
  const total = egypt + abroad || 1;
  const max = Math.max(1, ...rows.map((r) => r.patients));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "المرضى حسب البلد", "Patients by country")}</h1>
        <p className="text-sm text-muted">{L(locale, "حسب الدولة التي يقيم فيها المريض (وليس جنسيته). كشف العيادات يُحسب داخل مصر.", "By country of residence (not nationality). Clinic visits count as Egypt.")}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="card p-4"><p className="text-sm text-muted">{L(locale, "داخل مصر", "In Egypt")}</p><p className="text-3xl font-bold">{egypt}</p><p className="text-xs text-muted">{Math.round((egypt / total) * 100)}%</p></div>
        <div className="card p-4"><p className="text-sm text-muted">{L(locale, "خارج مصر", "Outside Egypt")}</p><p className="text-3xl font-bold">{abroad}</p><p className="text-xs text-muted">{Math.round((abroad / total) * 100)}%</p></div>
      </div>
      <CountryPicker rows={rows.map((r) => ({ code: r.country, name: countryName(r.country, locale), patients: r.patients }))} />
      <div className="card space-y-2 p-4">
        <p className="font-bold">{L(locale, "كل الدول", "All countries")}</p>
        {rows.map((r) => (
          <div key={r.country} className="grid grid-cols-[8rem_1fr_auto] items-center gap-2 text-sm">
            <span className="truncate">{countryName(r.country, locale)}</span>
            <span className="h-3 rounded bg-line"><span className="block h-3 rounded bg-crimson" style={{ width: `${(r.patients / max) * 100}%` }} /></span>
            <b>{r.patients}</b>
          </div>
        ))}
        {!rows.length && <p className="text-muted">{L(locale, "لا توجد بيانات بعد.", "No data yet.")}</p>}
      </div>
    </div>
  );
}
