"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocale } from "next-intl";
import { L, cn, money } from "@/lib/l";

type Grain = "day" | "week" | "month";
type Point = { from: string; to: string; value: number };

const utc = (d: string) => Date.parse(d + "T12:00:00Z");
const loc = (l: string) => (l === "ar" ? "ar-EG-u-nu-latn" : "en-GB");

/** Group daily totals into days, 7-day blocks (from the first day) or calendar months. */
function bucket(daily: [string, number][], grain: Grain): Point[] {
  if (grain === "day") return daily.map(([d, v]) => ({ from: d, to: d, value: v }));
  const out: Point[] = [];
  daily.forEach(([d, v], i) => {
    const key = grain === "week" ? String(Math.floor(i / 7)) : d.slice(0, 7);
    const last = out[out.length - 1] as (Point & { key?: string }) | undefined;
    if (last && last.key === key) { last.to = d; last.value += v; }
    else out.push({ from: d, to: d, value: v, key } as Point);
  });
  return out;
}

/** A round top for the scale: 1, 2 or 5 times a power of ten, split in four. */
function niceMax(v: number) {
  if (v <= 0) return 4;
  const step = v / 4, pow = 10 ** Math.floor(Math.log10(step)), f = step / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow * 4;
}

/** Smooth line through the points that never dips below or rises above its neighbours (monotone cubic). */
function smooth(p: [number, number][]) {
  if (p.length < 2) return p.length ? `M${p[0][0]},${p[0][1]}` : "";
  const n = p.length, dx: number[] = [], m: number[] = [], t: number[] = new Array(n);
  for (let i = 0; i < n - 1; i++) { dx.push(p[i + 1][0] - p[i][0]); m.push((p[i + 1][1] - p[i][1]) / (dx[i] || 1)); }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (2 * m[i - 1] * m[i]) / (m[i - 1] + m[i]);
  let d = `M${p[0][0]},${p[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${p[i][0] + h},${p[i][1] + t[i] * h} ${p[i + 1][0] - h},${p[i + 1][1] - t[i + 1] * h} ${p[i + 1][0]},${p[i + 1][1]}`;
  }
  return d;
}

/**
 * Revenue over the chosen dates: one line with a soft fill. It draws itself with a passing shine when the page opens
 * or the dates change, then stays still. Pointing (or the arrow keys) reads any point; a hidden table carries the same
 * numbers for screen readers.
 */
export function RevenueChart({ daily }: { daily: [string, number][] }) {
  const locale = useLocale(); const uid = useId().replace(/:/g, "");
  const days = daily.length;
  const allowed = useMemo<Grain[]>(() => [days <= 92 && "day", days >= 14 && "week", days >= 60 && "month"].filter(Boolean) as Grain[], [days]);
  const auto: Grain = days <= 45 ? "day" : days <= 180 ? "week" : "month";
  const [grain, setGrain] = useState<Grain>(auto);
  const g = allowed.includes(grain) ? grain : auto;
  const pts = useMemo(() => bucket(daily, g), [daily, g]);

  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)));
    ro.observe(el); setW(Math.round(el.clientWidth));
    return () => ro.disconnect();
  }, []);
  const [hi, setHi] = useState<number | null>(null);

  const H = 220, padL = 46, padR = 12, padT = 14, padB = 26;
  const plotW = Math.max(10, w - padL - padR), plotH = H - padT - padB;
  const top = niceMax(Math.max(0, ...pts.map((p) => p.value)));
  const x = (i: number) => padL + (pts.length <= 1 ? plotW / 2 : (i / (pts.length - 1)) * plotW);
  const y = (v: number) => padT + plotH - (v / top) * plotH;
  const xy = pts.map((p, i) => [x(i), y(p.value)] as [number, number]);
  const line = smooth(xy);
  const area = xy.length ? `${line}L${xy[xy.length - 1][0]},${padT + plotH}L${xy[0][0]},${padT + plotH}Z` : "";
  const total = pts.reduce((n, p) => n + p.value, 0);

  const compact = new Intl.NumberFormat(loc(locale), { notation: "compact", maximumFractionDigits: 1 });
  const dm = new Intl.DateTimeFormat(loc(locale), { timeZone: "UTC", day: "numeric", month: "short" });
  const my = new Intl.DateTimeFormat(loc(locale), { timeZone: "UTC", month: "long", year: "numeric" });
  const label = (p: Point) => g === "month" ? my.format(utc(p.from)) : p.from === p.to ? dm.format(utc(p.from)) : `${dm.format(utc(p.from))} – ${dm.format(utc(p.to))}`;
  const short = (p: Point) => g === "month" ? new Intl.DateTimeFormat(loc(locale), { timeZone: "UTC", month: "short" }).format(utc(p.from)) : dm.format(utc(p.from));
  // a few date labels that never crowd: first, last and evenly spaced ones between
  const ticks = useMemo(() => {
    const n = pts.length; if (!n) return [];
    const want = Math.max(2, Math.min(n, Math.floor(plotW / 84)));
    return [...new Set(Array.from({ length: want }, (_, k) => Math.round((k * (n - 1)) / Math.max(1, want - 1))))];
  }, [pts.length, plotW]);
  const names: Record<Grain, string> = { day: L(locale, "يومي", "Daily"), week: L(locale, "أسبوعي", "Weekly"), month: L(locale, "شهري", "Monthly") };

  const at = (clientX: number) => {
    const r = box.current?.getBoundingClientRect(); if (!r || !pts.length) return;
    const px = clientX - r.left;
    setHi(Math.max(0, Math.min(pts.length - 1, Math.round(((px - padL) / plotW) * (pts.length - 1)))));
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Escape") return;
    e.preventDefault();
    if (e.key === "Escape") return setHi(null);
    setHi((h) => Math.max(0, Math.min(pts.length - 1, (h ?? (e.key === "ArrowRight" ? -1 : pts.length)) + (e.key === "ArrowRight" ? 1 : -1))));
  };
  const tipLeft = hi == null ? 0 : Math.max(70, Math.min(w - 70, xy[hi][0]));

  return (
    <div>
      {allowed.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label={L(locale, "تجميع الرسم", "Chart grouping")}>
          {allowed.map((k) => (
            <button key={k} type="button" aria-pressed={g === k} onClick={() => { setGrain(k); setHi(null); }}
              className={cn("rounded-full border px-3 py-1 text-sm", g === k ? "border-crimson bg-blush font-semibold text-crimson" : "border-line text-ink-soft hover:border-crimson")}>{names[k]}</button>
          ))}
        </div>
      )}
      <div ref={box} dir="ltr" className="relative select-none" style={{ height: H }}>
        {w > 0 && (
          <svg key={`${g}:${daily[0]?.[0]}:${days}:${total}`} width={w} height={H} role="img" tabIndex={0}
            aria-label={L(locale, `رسم الإيرادات (${names[g]})، الإجمالي ${money(total, locale)}`, `Revenue chart (${names[g]}), total ${money(total, locale)}`)}
            className="revenue-chart block touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-crimson"
            onPointerMove={(e) => at(e.clientX)} onPointerDown={(e) => at(e.clientX)} onPointerLeave={(e) => { if (e.pointerType === "mouse") setHi(null); }}
            onKeyDown={key} onBlur={() => setHi(null)}>
            <defs>
              <linearGradient id={`${uid}f`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--color-crimson)" stopOpacity="0.28" />
                <stop offset="1" stopColor="var(--color-crimson)" stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id={`${uid}s`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="var(--chart-shine)" stopOpacity="0" />
                <stop offset="0.5" stopColor="var(--chart-shine)" stopOpacity="0.9" />
                <stop offset="1" stopColor="var(--chart-shine)" stopOpacity="0" />
              </linearGradient>
              <clipPath id={`${uid}c`}><path d={area} /></clipPath>
            </defs>
            {[0, 1, 2, 3, 4].map((k) => {
              const v = (top / 4) * k, yy = y(v);
              return (
                <g key={k}>
                  <line x1={padL} x2={w - padR} y1={yy} y2={yy} stroke="var(--color-line)" strokeWidth={1} strokeDasharray={k ? "3 4" : undefined} />
                  <text x={padL - 8} y={yy + 4} textAnchor="end" fontSize={11} fill="var(--color-muted)">{compact.format(v)}</text>
                </g>
              );
            })}
            {ticks.map((i) => (
              <text key={i} x={x(i)} y={H - 6} fontSize={11} fill="var(--color-muted)" textAnchor={i === 0 && pts.length > 1 ? "start" : i === pts.length - 1 && pts.length > 1 ? "end" : "middle"}>{short(pts[i])}</text>
            ))}
            <path d={area} fill={`url(#${uid}f)`} className="chart-rise" />
            <g clipPath={`url(#${uid}c)`}>
              <rect className="chart-shine" x={padL - plotW * 0.35} y={padT} width={plotW * 0.35} height={plotH} fill={`url(#${uid}s)`} style={{ ["--chart-travel" as string]: `${plotW * 1.35}px` }} />
            </g>
            <path d={line} fill="none" stroke="var(--color-crimson)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" pathLength={1} className="chart-draw" />
            {pts.length === 1 && <circle cx={xy[0][0]} cy={xy[0][1]} r={4} fill="var(--color-crimson)" stroke="var(--chart-surface)" strokeWidth={2} />}
            {hi != null && (
              <g pointerEvents="none">
                <line x1={xy[hi][0]} x2={xy[hi][0]} y1={padT} y2={padT + plotH} stroke="var(--color-muted)" strokeWidth={1} />
                <circle cx={xy[hi][0]} cy={xy[hi][1]} r={5} fill="var(--color-crimson)" stroke="var(--chart-surface)" strokeWidth={2} />
              </g>
            )}
          </svg>
        )}
        {hi != null && w > 0 && (
          <div className="pointer-events-none absolute top-0 z-10 w-max max-w-[60vw] -translate-x-1/2 rounded-lg border border-line bg-white px-2.5 py-1.5 text-center shadow-md" style={{ left: tipLeft }} dir={locale === "en" ? "ltr" : "rtl"}>
            <p className="text-sm font-bold">{money(pts[hi].value, locale)}</p>
            <p className="text-xs text-muted">{label(pts[hi])}</p>
          </div>
        )}
        {w > 0 && total === 0 && <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm text-muted" dir={locale === "en" ? "ltr" : "rtl"}>{L(locale, "لا توجد إيرادات في هذه المدة.", "No revenue in these dates.")}</p>}
      </div>
      <table className="sr-only">
        <caption>{L(locale, "الإيرادات حسب المدة", "Revenue by period")}</caption>
        <thead><tr><th>{L(locale, "المدة", "Period")}</th><th>{L(locale, "الإيراد", "Revenue")}</th></tr></thead>
        <tbody>{pts.map((p) => <tr key={p.from}><td>{label(p)}</td><td>{money(p.value, locale)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
