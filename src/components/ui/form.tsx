"use client";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { cn } from "@/lib/l";

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && <p className="flex items-center gap-1 text-sm font-semibold text-err"><AlertCircle size={15} aria-hidden />{error}</p>}
    </div>
  );
}

export function Alert({ kind = "error", children }: { kind?: "error" | "ok" | "info" | "warn"; children: React.ReactNode }) {
  const map = {
    error: ["bg-err-soft text-err border-err/30", AlertCircle],
    ok: ["bg-ok-soft text-ok border-ok/30", CheckCircle2],
    info: ["bg-paper text-ink-soft border-line", Info],
    warn: ["bg-warn-soft text-warn border-warn/30", Info],
  } as const;
  const [cls, Icon] = map[kind];
  return (
    <div role={kind === "error" ? "alert" : "status"} className={cn("flex items-start gap-2 rounded-xl border px-4 py-3 text-sm", cls)}>
      <Icon size={18} className="mt-0.5 shrink-0" aria-hidden /><div>{children}</div>
    </div>
  );
}

/** Translate an error code from a server action. */
export function useErr() {
  const t = useTranslations("errors");
  return (code?: string | null) => (code ? (t.has(code) ? t(code) : t("generic")) : null);
}

export function Submit({ children, pending, className, variant = "primary" }: { children: React.ReactNode; pending?: boolean; className?: string; variant?: "primary" | "secondary" }) {
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={cn("btn", variant === "primary" ? "btn-primary" : "btn-secondary", className)}>
      {pending && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

export function DevCode({ code }: { code?: string | null }) {
  if (!code) return null;
  return <Alert kind="warn">Test environment code / رمز بيئة التجربة: <b dir="ltr" className="font-mono text-base tracking-widest">{code}</b></Alert>;
}
