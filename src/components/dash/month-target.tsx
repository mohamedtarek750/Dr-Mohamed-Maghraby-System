"use client";
import { useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { setMonthTargetAction } from "@/app/actions/staff";
import { Alert, useErr } from "../ui/form";
import { L } from "@/lib/l";

/** Set or change the month's income target in place (empty or 0 removes it). */
export function MonthTargetForm({ amount }: { amount: number }) {
  const locale = useLocale(); const router = useRouter(); const err = useErr();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(amount ? String(amount) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (!edit) return <button type="button" className="btn btn-ghost btn-sm text-crimson" onClick={() => setEdit(true)}>{amount ? L(locale, "تغيير الهدف", "Change target") : L(locale, "حدّد هدفًا لدخل الشهر", "Set a monthly income target")}</button>;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault(); setError(null);
      const n = Number(v.replace(/[^\d]/g, "") || 0);
      start(async () => { const r = await setMonthTargetAction(n); if (!r.ok) { setError(r.error); return; } setEdit(false); router.refresh(); });
    }}>
      <label className="text-sm font-semibold">{L(locale, "هدف دخل الشهر (بالجنيه)", "Month income target (EGP)")}
        <input className="input mt-1 block w-44" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} placeholder="200000" autoFocus />
      </label>
      <button className="btn btn-primary btn-sm" disabled={busy}>{L(locale, "حفظ", "Save")}</button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(false)}>{L(locale, "إلغاء", "Cancel")}</button>
      {error && <div className="basis-full"><Alert>{err(error)}</Alert></div>}
    </form>
  );
}
