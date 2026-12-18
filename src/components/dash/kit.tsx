"use client";
import { useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { Alert, useErr } from "../ui/form";
import { cn } from "@/lib/l";

type R = { ok: true; data?: unknown } | { ok: false; error: string; details?: Record<string, unknown> };

/** Runs a server action, shows errors (incl. affected-booking lists), refreshes on success. */
export function useRun() {
  const router = useRouter(); const err = useErr();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ code: string; details?: Record<string, unknown> } | null>(null);
  const [ok, setOk] = useState(false);
  const run = (fn: () => Promise<R>, onOk?: (d: unknown) => void) => start(async () => {
    setError(null); setOk(false);
    const r = await fn();
    if (!r.ok) { setError({ code: r.error, details: r.details }); return; }
    setOk(true); onOk?.(r.data); router.refresh();
  });
  const view = <ErrorView error={error} msg={err(error?.code)} />;
  return { run, pending, error, ok, view, setOk };
}

function ErrorView({ error, msg }: { error: { code: string; details?: Record<string, unknown> } | null; msg: string | null }) {
  const locale = useLocale();
  if (!error) return null;
  const list = (error.details?.bookings as { id: string; code: string; name: string; date: string; startTime: string }[] | undefined) ?? [];
  return (
    <Alert>
      <p>{msg}</p>
      {list.length > 0 && (
        <ul className="mt-2 space-y-1">
          {list.map((b) => <li key={b.id}><a className="underline" href={`${locale === "en" ? "/en" : ""}/dashboard/bookings/${b.id}`}>{b.code}</a> — {b.name} — {b.date} {b.startTime}</li>)}
        </ul>
      )}
    </Alert>
  );
}

export function ActionButton({ action, children, variant = "secondary", confirmText, className, onOk }: { action: () => Promise<R>; children: React.ReactNode; variant?: "primary" | "secondary" | "ghost"; confirmText?: string; className?: string; onOk?: (d: unknown) => void }) {
  const { run, pending, view } = useRun();
  return (
    <span className="inline-flex flex-col gap-2">
      <button type="button" disabled={pending} className={cn("btn btn-sm", `btn-${variant}`, className)} onClick={() => { if (confirmText && !confirm(confirmText)) return; run(action, onOk); }}>
        {pending && <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}{children}
      </button>
      {view}
    </span>
  );
}

export function Section({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="card p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{title}</h2>{actions}</div>
      {children}
    </section>
  );
}

export function Occ({ taken, cap, label }: { taken: number | null; cap: number; label: string }) {
  const of = useLocale() === "en" ? "of" : "من";
  // nothing to say about a kind with no places and no bookings (unsold urgent places that turned regular)
  if (taken == null || (cap === 0 && taken === 0)) return null;
  const full = taken >= cap;
  return <span className={cn("chip", full ? "bg-blush text-crimson" : "bg-paper text-ink-soft")}>{label}: {taken} {of} {cap}</span>;
}
