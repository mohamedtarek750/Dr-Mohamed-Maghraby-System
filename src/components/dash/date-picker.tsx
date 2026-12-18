"use client";
import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/l";

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Month calendar where days before `min` cannot be tapped at all (unlike the phone's native date picker). */
/** `marked`: days that have something on them (working periods); they are shown stronger and the others fainter, all still tappable. */
export function DatePicker({ value, min, onChange, label, marked }: { value: string; min: string; onChange: (d: string) => void; label: string; marked?: Set<string> | null }) {
  const locale = useLocale();
  const [y0, m0] = value.split("-").map(Number);
  const [view, setView] = useState({ y: y0, m: m0 - 1 });
  useEffect(() => setView({ y: y0, m: m0 - 1 }), [y0, m0]);
  const [minY, minM] = min.split("-").map(Number);
  const atMin = view.y === minY && view.m === minM - 1;
  const first = new Date(Date.UTC(view.y, view.m, 1));
  const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 1) % 7; // week starts on Saturday
  const fmt = (o: Intl.DateTimeFormatOptions, d: Date) => new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", { ...o, timeZone: "UTC" }).format(d);
  const names = Array.from({ length: 7 }, (_, i) => fmt({ weekday: "narrow" }, new Date(Date.UTC(2024, 0, 6 + i))));
  const move = (n: number) => setView((v) => { const d = new Date(Date.UTC(v.y, v.m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  return (
    <div className="rounded-xl border border-line p-3" role="group" aria-label={label}>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" className="btn btn-ghost btn-sm" disabled={atMin} onClick={() => move(-1)} aria-label={locale === "en" ? "Previous month" : "الشهر السابق"}>{locale === "en" ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}</button>
        <b>{fmt({ month: "long", year: "numeric" }, first)}</b>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => move(1)} aria-label={locale === "en" ? "Next month" : "الشهر التالي"}>{locale === "en" ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted">{names.map((n, i) => <span key={i}>{n}</span>)}</div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = iso(view.y, view.m, i + 1); const past = d < min;
          return (
            <button key={d} type="button" data-date={d} disabled={past} aria-pressed={d === value} onClick={() => onChange(d)}
              className={cn("relative h-10 rounded-lg text-sm", past ? "cursor-not-allowed text-line" : "hover:bg-blush", !past && marked && (marked.has(d) ? "font-bold" : "text-muted"), d === value && "bg-crimson font-bold text-white hover:bg-crimson", d === min && d !== value && "ring-1 ring-crimson")}>
              {i + 1}
              {!past && marked?.has(d) && <span aria-hidden className={cn("absolute inset-x-0 bottom-1 mx-auto h-1 w-1 rounded-full", d === value ? "bg-white" : "bg-crimson")} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
