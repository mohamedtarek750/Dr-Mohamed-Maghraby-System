"use client";
import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { useRun } from "./kit";
import { SlotPicker } from "./booking-actions";
import { activeBranchesAction, resolveCancelAction, resolveMoveAction } from "@/app/actions/staff";
import { L, cn } from "@/lib/l";

export type AffectedBooking = { id: string; code: string; name: string; phone?: string; date: string; startTime: string; endTime?: string; branchId?: string; status?: string };

/**
 * A schedule change was refused because these bookings would be left without a period.
 * Each one is moved to another period or cancelled with a full refund; then the change can be saved again.
 */
export function AffectedList({ bookings, onRetry, retryLabel }: { bookings: AffectedBooking[]; onRetry?: () => void; retryLabel?: string }) {
  const locale = useLocale();
  const [done, setDone] = useState<Record<string, "moved" | "cancelled">>({});
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { activeBranchesAction().then((r) => r.ok && setBranches((r.data as { id: string; nameAr: string; nameEn: string }[]).map((b) => ({ id: b.id, name: locale === "en" ? b.nameEn : b.nameAr })))); }, [locale]);
  const left = bookings.filter((b) => !done[b.id]).length;
  return (
    <div className="space-y-3">
      <p className="text-sm">{L(locale, "لم يُحفظ التغيير لأن هذه الحجوزات ستبقى بلا فترة. انقل كل حجز لفترة أخرى أو ألغِه مع رد المبلغ كاملًا، ثم احفظ مرة أخرى. كل حجز تعالجه من هنا يظهر في قائمة «يجب الإبلاغ» في شاشة مكالمات التأكيد.", "Not saved: these bookings would be left without a period. Move each one to another period or cancel it with a full refund, then save again. Each booking handled here appears on the “Must inform” list on the Confirmation calls screen.")}</p>
      <ul className="space-y-2">
        {bookings.map((b) => <Row key={b.id} b={b} branches={branches} state={done[b.id]} onDone={(s) => setDone((d) => ({ ...d, [b.id]: s }))} />)}
      </ul>
      {onRetry && <button type="button" className="btn btn-primary w-full" disabled={left > 0} onClick={onRetry}>{retryLabel ?? L(locale, "حفظ التغيير مرة أخرى", "Try saving again")}{left > 0 && L(locale, ` (باقي ${left})`, ` (${left} left)`)}</button>}
    </div>
  );
}

function Row({ b, branches, state, onDone }: { b: AffectedBooking; branches: { id: string; name: string }[]; state?: "moved" | "cancelled"; onDone: (s: "moved" | "cancelled") => void }) {
  const locale = useLocale();
  const [mode, setMode] = useState<"move" | null>(null);
  const [pick, setPick] = useState<{ sessionId: string; visitType: string } | null>(null);
  const { run, pending, view } = useRun();
  return (
    <li className={cn("rounded-xl border border-line bg-white p-3 text-sm", state && "opacity-60")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span><b>{b.name}</b> · <a className="underline" dir="ltr" href={`${locale === "en" ? "/en" : ""}/dashboard/bookings/${b.id}`}>{b.code}</a>
          <span className="block text-muted" dir="ltr">{b.date} · {b.startTime}{b.endTime ? `–${b.endTime}` : ""}</span></span>
        {state ? <span className="chip bg-ok-soft text-ok">{state === "moved" ? L(locale, "نُقل", "Moved") : L(locale, "أُلغي برد كامل", "Cancelled, full refund")}</span> : (
          <span className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMode(mode ? null : "move")}>{L(locale, "نقل لفترة أخرى", "Move")}</button>
            <button type="button" className="btn btn-ghost btn-sm text-err" disabled={pending}
              onClick={() => confirm(L(locale, `إلغاء حجز ${b.name} ورد المبلغ كاملًا؟`, `Cancel ${b.name}'s booking with a full refund?`)) && run(() => resolveCancelAction(b.id), () => onDone("cancelled"))}>{L(locale, "إلغاء برد كامل", "Cancel, full refund")}</button>
          </span>
        )}
      </div>
      {mode === "move" && !state && branches.length > 0 && (
        <div className="mt-3 space-y-2">
          <SlotPicker branches={branches} defaultBranch={b.branchId} bookingId={b.id} onPick={(p) => setPick(p)} onClear={() => setPick(null)} />
          <button type="button" className="btn btn-primary btn-sm" disabled={!pick || pending}
            onClick={() => run(() => resolveMoveAction(b.id, pick!.sessionId, pick!.visitType as "regular" | "urgent"), () => { setMode(null); onDone("moved"); })}>{L(locale, "تأكيد النقل (بدون أي فرق)", "Confirm move (no charge)")}</button>
        </div>
      )}
      {view}
    </li>
  );
}
