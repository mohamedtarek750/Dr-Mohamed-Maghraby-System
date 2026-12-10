"use client";
import { createContext, useContext, useEffect, useRef, useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { X, Minus, Plus, CheckCircle2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Alert, useErr } from "../ui/form";
import { L, cn } from "@/lib/l";
import { AffectedList } from "./affected-list";

type R = { ok: true; data?: unknown } | { ok: false; error: string; details?: Record<string, unknown> };

/* ---------------- Toast ---------------- */
const ToastCtx = createContext<(msg: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }: { children: React.ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 2600); return () => clearTimeout(t); }, [msg]);
  return (
    <ToastCtx.Provider value={setMsg}>
      {children}
      {msg && (
        <div role="status" className="fixed inset-x-0 bottom-6 z-[70] mx-auto flex w-fit max-w-[90vw] items-center gap-2 rounded-full bg-ink px-5 py-3 text-sm font-semibold text-white shadow-lg">
          <CheckCircle2 size={18} className="text-green-300" />{msg}
        </div>
      )}
    </ToastCtx.Provider>
  );
}

/* ---------------- Sheet: one focused editor with a single Save ---------------- */
export function Sheet({ open, title, onClose, dirty, children, footer }: {
  open: boolean; title: string; onClose: () => void; dirty?: boolean; children: React.ReactNode; footer?: React.ReactNode;
}) {
  const locale = useLocale();
  const tryClose = () => { if (dirty && !confirm(L(locale, "لم تحفظ التغييرات. هل تريد الخروج بدون حفظ؟", "You have unsaved changes. Leave without saving?"))) return; onClose(); };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") tryClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  });
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center" onClick={tryClose}>
      <div role="dialog" aria-modal aria-label={title} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-white shadow-xl sm:max-w-lg sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={tryClose} className="btn btn-ghost btn-sm px-2" aria-label={L(locale, "إغلاق", "Close")}><X size={20} /></button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="border-t border-line px-5 py-4" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>{footer}</div>}
      </div>
    </div>
  );
}

/** Runs a save action; on success closes, refreshes and shows a toast. */
export function useSave() {
  const router = useRouter(); const toast = useToast(); const err = useErr(); const locale = useLocale();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ code: string; details?: Record<string, unknown> } | null>(null);
  const last = useRef<{ fn: () => Promise<R>; onOk?: (d: unknown) => void; okMsg?: string } | null>(null);
  const save = (fn: () => Promise<R>, onOk?: (d: unknown) => void, okMsg?: string) => start(async () => {
    last.current = { fn, onOk, okMsg };
    setError(null);
    const r = await fn();
    if (!r.ok) { setError({ code: r.error, details: r.details }); return; }
    toast(okMsg ?? L(locale, "تم الحفظ", "Saved"));
    onOk?.(r.data);
    router.refresh();
  });
  const list = (error?.details?.bookings as { id: string; code: string; name: string; date: string; startTime: string }[] | undefined) ?? [];
  const view = error ? (
    <Alert>
      <p>{err(error.code)}</p>
    </Alert>
  ) : null;
  const affected = error && list.length > 0 ? <AffectedList bookings={list} onRetry={() => last.current && save(last.current.fn, last.current.onOk, last.current.okMsg)} /> : null;
  return { save, pending, view: <>{view}{affected}</>, clear: () => setError(null) };
}

export function SaveBar({ onSave, onCancel, pending, disabled, saveLabel }: { onSave: () => void; onCancel: () => void; pending?: boolean; disabled?: boolean; saveLabel?: string }) {
  const locale = useLocale();
  return (
    <div className="flex gap-2">
      <button type="button" className="btn btn-primary flex-1" disabled={pending || disabled} onClick={onSave}>
        {pending && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
        {saveLabel ?? L(locale, "حفظ", "Save")}
      </button>
      <button type="button" className="btn btn-secondary" onClick={onCancel}>{L(locale, "إلغاء", "Cancel")}</button>
    </div>
  );
}

/* ---------------- Inputs that need no typing ---------------- */
export function Stepper({ value, onChange, min = 0, max = 200, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; label: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl bg-paper p-3">
      <span className="font-semibold">{label}</span>
      <div className="flex items-center gap-2">
        <button type="button" className="grid h-11 w-11 place-items-center rounded-full border border-line bg-white text-xl disabled:opacity-40" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} aria-label="-"><Minus size={18} /></button>
        <span className="w-10 text-center text-xl font-bold tabular-nums" aria-live="polite">{value}</span>
        <button type="button" className="grid h-11 w-11 place-items-center rounded-full border border-line bg-white text-xl disabled:opacity-40" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} aria-label="+"><Plus size={18} /></button>
      </div>
    </div>
  );
}

export const fmt12 = (t: string, locale: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${locale === "ar" ? (h < 12 ? "صباحًا" : "مساءً") : h < 12 ? "AM" : "PM"}`;
};
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

export function TimeSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const locale = useLocale();
  const opts = TIMES.includes(value) ? TIMES : [...TIMES, value].sort();
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select className="input mt-1 text-lg" value={value} onChange={(e) => onChange(e.target.value)}>
        {opts.map((t) => <option key={t} value={t}>{fmt12(t, locale)}</option>)}
      </select>
    </label>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-2xl bg-paper p-3 text-start disabled:opacity-50">
      <span><span className="block font-semibold">{label}</span>{hint && <span className="block text-xs text-muted">{hint}</span>}</span>
      <span className={cn("relative h-7 w-12 shrink-0 rounded-full transition", checked ? "bg-ok" : "bg-line")}>
        <span className={cn("absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all", checked ? "start-[1.4rem]" : "start-0.5")} />
      </span>
    </button>
  );
}

/** Read-only row with an edit button — the standard way to show a setting. */
export function SettingRow({ label, value, onEdit, editLabel }: { label: string; value: React.ReactNode; onEdit?: () => void; editLabel?: string }) {
  const locale = useLocale();
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line py-3 last:border-0">
      <div className="min-w-0"><p className="text-sm text-muted">{label}</p><div className="font-semibold">{value}</div></div>
      {onEdit && <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={onEdit}>{editLabel ?? L(locale, "تعديل", "Edit")}</button>}
    </div>
  );
}

export function Tabs({ tabs, active, onChange }: { tabs: { key: string; label: string }[]; active: string; onChange: (k: string) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-2xl bg-white p-1 shadow-sm ring-1 ring-line" role="tablist">
      {tabs.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={active === t.key} onClick={() => onChange(t.key)}
          className={cn("btn btn-sm flex-1 whitespace-nowrap", active === t.key ? "bg-crimson text-white" : "btn-ghost")}>{t.label}</button>
      ))}
    </div>
  );
}

export function useDirty<T>(initial: T) {
  const base = useRef(JSON.stringify(initial));
  const [v, setV] = useState(initial);
  const reset = (x: T) => { base.current = JSON.stringify(x); setV(x); };
  return { v, setV, dirty: JSON.stringify(v) !== base.current, reset };
}
