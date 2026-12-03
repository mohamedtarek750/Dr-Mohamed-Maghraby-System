"use client";
import { useMemo, useState } from "react";
import { useLocale } from "next-intl";
import { sortedCountries } from "@/lib/countries";
import { L } from "@/lib/l";

/** Pick any country to see how many patients live there. */
export function CountryPicker({ rows }: { rows: { code: string; name: string; patients: number }[] }) {
  const locale = useLocale();
  const all = useMemo(() => sortedCountries(locale), [locale]);
  const [c, setC] = useState("");
  const n = rows.find((r) => r.code === c)?.patients ?? 0;
  return (
    <div className="card space-y-3 p-4">
      <label className="block"><span className="label">{L(locale, "اختر دولة", "Choose a country")}</span>
        <select className="input mt-1 text-lg" value={c} onChange={(e) => setC(e.target.value)}>
          <option value="">—</option>{all.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
        </select></label>
      {c && <p className="text-lg">{L(locale, `عدد المرضى المقيمين في ${all.find((x) => x.code === c)?.name}:`, `Patients living in ${all.find((x) => x.code === c)?.name}:`)} <b className="text-2xl text-crimson">{n}</b></p>}
    </div>
  );
}
