"use client";
import { useEffect, useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { Home, CalendarCheck, Pill, FolderOpen, Settings, MessageCircleQuestion, TrendingUp, Bell } from "lucide-react";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { Alert, useErr } from "./ui/form";
import { Sheet } from "./dash/ui";
import { markNoticesSeenAction, saveProgressAction, saveQuestionsAction } from "@/app/actions/account";
import { L, cn } from "@/lib/l";

const ICONS = { home: Home, visits: CalendarCheck, rx: Pill, files: FolderOpen, settings: Settings };
export type PortalItem = { href: string; label: string; icon: keyof typeof ICONS };

/** Tabs under the header on a wide screen; a bar fixed to the bottom on a phone (with room for the home indicator). */
export function PortalNav({ items }: { items: PortalItem[] }) {
  const path = usePathname();
  const active = (h: string) => (h === "/account" ? path === h : path.startsWith(h));
  return (
    <>
      <nav aria-label="account" className="mx-auto hidden max-w-4xl gap-1 px-4 pt-4 sm:flex">
        {items.map((i) => {
          const Icon = ICONS[i.icon];
          return (
            <Link key={i.href} href={i.href} aria-current={active(i.href) ? "page" : undefined}
              className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm", active(i.href) ? "bg-blush font-semibold text-crimson" : "text-ink-soft hover:bg-white")}>
              <Icon size={17} aria-hidden />{i.label}
            </Link>
          );
        })}
      </nav>
      <nav aria-label="account" className="fixed inset-x-0 bottom-0 z-40 grid border-t border-line bg-white sm:hidden"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, paddingBottom: "env(safe-area-inset-bottom)" }}>
        {items.map((i) => {
          const Icon = ICONS[i.icon];
          return (
            <Link key={i.href} href={i.href} aria-current={active(i.href) ? "page" : undefined}
              className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", active(i.href) ? "font-semibold text-crimson" : "text-ink-soft")}>
              <Icon size={21} aria-hidden />{i.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}

/** The bell in the account header, with the number of messages not opened yet. Opening the page clears the number. */
export function NoticeBell({ count, label }: { count: number; label: string }) {
  const path = usePathname();
  const here = path.startsWith("/account/notifications");
  const [cleared, setCleared] = useState(0);
  useEffect(() => { if (here && count > 0) { setCleared(count); void markNoticesSeenAction(); } }, [here, count]);
  const n = here ? 0 : Math.max(0, count - cleared);
  return (
    <Link href="/account/notifications" aria-label={n ? `${label} (${n})` : label} aria-current={here ? "page" : undefined}
      className={cn("relative grid h-10 w-10 place-items-center rounded-full", here ? "bg-blush text-crimson" : "text-ink-soft hover:bg-paper")}>
      <Bell size={20} aria-hidden />
      {n > 0 && <span className="absolute end-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-crimson px-1 text-[10px] font-bold leading-none text-white">{n > 9 ? "9+" : n}</span>}
    </Link>
  );
}

const pct = (r: number) => (r < 0 ? null : `${r * 10}%`);

/** "How much better do you feel than at the visit before?" — worse, or 0% to 100% in steps of 10. */
export function ProgressRate({ bookingId, rating, note }: { bookingId: string; rating: number | null; note: string | null }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<number>(rating ?? 5); const [n, setN] = useState(note ?? "");
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  const shown = rating == null ? null : rating < 0 ? L(locale, "أسوأ من الزيارة السابقة", "Worse than the visit before") : L(locale, `أفضل بنسبة ${pct(rating)}`, `${pct(rating)} better`);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn("btn btn-sm", rating == null ? "btn-primary" : "btn-secondary")}>
        <TrendingUp size={16} aria-hidden />{shown ?? L(locale, "قيّم تحسّنك", "Rate your progress")}
      </button>
      <Sheet open={open} title={L(locale, "مقارنة بالزيارة السابقة", "Compared with the visit before")} onClose={() => setOpen(false)}
        footer={<button type="button" className="btn btn-primary w-full" disabled={pending} onClick={() => start(async () => {
          const r = await saveProgressAction({ bookingId, rating: v, note: n || null });
          if (r.ok) { setOpen(false); router.refresh(); } else setE(r.error);
        })}>{L(locale, "حفظ", "Save")}</button>}>
        {e && <Alert>{err(e)}</Alert>}
        <p className="text-sm text-ink-soft">{L(locale, "كم تشعر أن حالتك تحسنت منذ الزيارة السابقة؟ يساعد ذلك الطبيب على متابعة العلاج.", "How much better do you feel since the visit before? This helps the doctor follow your treatment.")}</p>
        <div className="text-center text-3xl font-bold text-crimson" aria-live="polite">{v < 0 ? L(locale, "أسوأ", "Worse") : pct(v)}</div>
        <input type="range" min={0} max={10} step={1} value={v < 0 ? 0 : v} onChange={(x) => setV(Number(x.target.value))} className="w-full accent-[var(--color-crimson)]" aria-label={L(locale, "نسبة التحسن", "Improvement")} />
        <div className="flex justify-between text-xs text-muted"><span>{L(locale, "لا تحسن", "No change")}</span><span>{L(locale, "تحسن كامل", "Fully better")}</span></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v < 0} onChange={(x) => setV(x.target.checked ? -1 : 5)} />{L(locale, "أشعر أن حالتي أسوأ", "I feel worse")}</label>
        <label className="block"><span className="label">{L(locale, "ملاحظة للطبيب (اختياري)", "A note for the doctor (optional)")}</span>
          <textarea className="input mt-1" maxLength={500} value={n} onChange={(x) => setN(x.target.value)} /></label>
      </Sheet>
    </>
  );
}

/** Questions the patient wants to ask at the visit; the doctor sees them with the booking. */
export function QuestionsBox({ bookingId, text, editable }: { bookingId: string; text: string | null; editable: boolean }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [open, setOpen] = useState(false); const [t, setT] = useState(text ?? "");
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  if (!editable && !text) return null;
  return (
    <div className="card space-y-2 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <MessageCircleQuestion className="mt-0.5 shrink-0 text-crimson" size={22} aria-hidden />
          <div>
            <h2 className="font-bold">{L(locale, "أسئلتك للطبيب", "Your questions for the doctor")}</h2>
            <p className="text-sm text-ink-soft">{text ? L(locale, "سيطّلع عليها الطبيب قبل الكشف.", "The doctor will read them before the visit.") : L(locale, "اكتب ما تريد أن تسأل عنه حتى لا تنساه في الزيارة.", "Write what you want to ask so you don't forget it at the visit.")}</p>
          </div>
        </div>
        {editable && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>{text ? L(locale, "تعديل", "Edit") : L(locale, "إضافة", "Add")}</button>}
      </div>
      {text && <p className="whitespace-pre-wrap rounded-xl bg-paper p-3 text-sm">{text}</p>}
      <Sheet open={open} title={L(locale, "أسئلتك للطبيب", "Your questions for the doctor")} onClose={() => setOpen(false)} dirty={t !== (text ?? "")}
        footer={<button type="button" className="btn btn-primary w-full" disabled={pending} onClick={() => start(async () => {
          const r = await saveQuestionsAction({ bookingId, text: t });
          if (r.ok) { setOpen(false); router.refresh(); } else setE(r.error);
        })}>{L(locale, "حفظ", "Save")}</button>}>
        {e && <Alert>{err(e)}</Alert>}
        <textarea className="input min-h-40" maxLength={1500} value={t} onChange={(x) => setT(x.target.value)}
          placeholder={L(locale, "مثال: هل أستمر على الدواء نفسه؟ هل أحتاج تحليلًا؟", "e.g. Should I keep taking the same medicine? Do I need a test?")} />
      </Sheet>
    </div>
  );
}
