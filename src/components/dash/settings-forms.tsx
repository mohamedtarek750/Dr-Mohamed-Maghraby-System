"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { useRun, ActionButton } from "./kit";
import * as S from "@/app/actions/staff";
import { L, cn } from "@/lib/l";

export function ContentEditor({ k, label, ar, en }: { k: string; label: string; ar: string; en: string }) {
  const locale = useLocale(); const [a, setA] = useState(ar); const [e, setE] = useState(en); const { run, pending, view, ok } = useRun();
  return (
    <details className="card p-4">
      <summary className="cursor-pointer font-semibold">{label}</summary>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <label className="text-sm">العربية<textarea className="input min-h-64" value={a} onChange={(x) => setA(x.target.value)} /></label>
        <label className="text-sm">English<textarea dir="ltr" className="input min-h-64" value={e} onChange={(x) => setE(x.target.value)} /></label>
      </div>
      <p className="mt-2 text-xs text-muted">{L(locale, "التنسيق: سطر فارغ = فقرة جديدة، «## » = عنوان، «- » = نقطة.", "Format: blank line = new paragraph, “## ” = heading, “- ” = bullet.")}</p>
      {view}{ok && <p className="text-xs text-ok">✓</p>}
      <button className="btn btn-primary btn-sm mt-2" disabled={pending} onClick={() => run(() => S.saveContentAction(k, a, e))}>{L(locale, "حفظ ونشر", "Save and publish")}</button>
    </details>
  );
}

