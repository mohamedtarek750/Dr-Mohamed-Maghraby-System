"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { Sheet, SaveBar, Stepper, TimeSelect, Toggle, Tabs, SettingRow, useSave, useDirty, fmt12 } from "./ui";
import * as S from "@/app/actions/staff";
import type { Policy, Contact, Transfer, Identity, ClinicRules, MonthlyReport, WeeklyDigest, DigestSection } from "@/server/services/settings";
import { GROUPS, pickSeat, type OnlinePlace, type OnlineSeats, type SeatKind } from "@/lib/online-places";
import { L, money, cn } from "@/lib/l";

type Branch = { id: string; slug: string; nameAr: string; nameEn: string; addressAr: string; addressEn: string; landmarksAr: string; landmarksEn: string; mapUrl: string | null; isOnline: boolean; active: boolean; sort: number };
type Price = { branchId: string; visitType: string; price: number; offered: boolean };
export type GatewayStatus = { live: boolean; mockAllowed: boolean; keys: { key: string; set: boolean }[]; callbackUrl: string; returnUrl: string };
type Method = { key: string; nameAr: string; nameEn: string; enabled: boolean; instant: boolean; channel: string; instructionsAr: string | null; instructionsEn: string | null; configured: boolean };

export function ClinicSettings(p: {
  branches: Branch[]; prices: Price[]; methods: Method[]; policy: Policy; contact: Contact; transfer: Transfer; identity: Identity; onlineSeats: OnlineSeats; branchPlaces: Record<string, { regular: number; urgent: number }>; clinicRules: ClinicRules;
  monthlyReport: MonthlyReport; weeklyDigest: WeeklyDigest; openBookings: Record<string, number>; gatewayStatus: GatewayStatus;
  can: { branches: boolean; prices: boolean; methods: boolean; policies: boolean; contact: boolean; content: boolean; owner: boolean };
}) {
  const locale = useLocale();
  const tabs = [
    p.can.owner && { key: "doctor", label: L(locale, "قرارات الطبيب", "Doctor's rules") },
    p.can.prices && { key: "prices", label: L(locale, "الأسعار والأماكن", "Prices and places") },
    p.can.branches && { key: "branches", label: L(locale, "الفروع", "Branches") },
    p.can.methods && { key: "methods", label: L(locale, "طرق الدفع", "Payment") },
    p.can.policies && { key: "policies", label: L(locale, "قواعد الحجز", "Booking rules") },
    (p.can.contact || p.can.content) && { key: "contact", label: L(locale, "التواصل", "Contact") },
  ].filter(Boolean) as { key: string; label: string }[];
  const [tab, setTab] = useState(tabs[0]?.key ?? "");
  return (
    <div className="space-y-4">
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      {tab === "prices" && <Prices branches={p.branches} prices={p.prices} seats={p.onlineSeats} places={p.branchPlaces} />}
      {tab === "doctor" && <DoctorRules rules={p.clinicRules} report={p.monthlyReport} weekly={p.weeklyDigest} branches={p.branches} open={p.openBookings} />}
      {tab === "branches" && <Branches branches={p.branches} />}
      {tab === "methods" && <Methods methods={p.methods} transfer={p.transfer} status={p.gatewayStatus} />}
      {tab === "policies" && <Policies policy={p.policy} />}
      {tab === "contact" && <ContactTab contact={p.contact} identity={p.identity} canContact={p.can.contact} canContent={p.can.content} />}
    </div>
  );
}

/* ---------------- Prices and places ---------------- */
const KINDS: [SeatKind, string, string][] = [
  ["egypt", "مقيم داخل مصر (أي جنسية)", "Living in Egypt (any nationality)"],
  ["egyptianAbroad", "مصري مقيم خارج مصر", "Egyptian living abroad"],
  ["foreignAbroad", "غير مصري مقيم خارج مصر", "Non-Egyptian living abroad"],
  ["urgent", "مستعجل (من امتلأت أماكن فئته)", "Urgent (their own group is full)"],
];
const kindName = (k: SeatKind, locale: string) => { const x = KINDS.find(([key]) => key === k)!; return L(locale, x[1], x[2]); };
const kindList = (ks: SeatKind[], locale: string) => KINDS.filter(([k]) => ks.includes(k)).map(([k]) => kindName(k, locale)).join(L(locale, "، ", ", "));
function placeLine(p: OnlinePlace, locale: string) {
  const open = p.releaseHours > 0 && p.releaseTo.length
    ? L(locale, ` · إن لم يُحجز يُفتح قبل الموعد بـ ${p.releaseHours} ساعة لـ: ${kindList(p.releaseTo, "ar")}`, ` · if nobody books it, opens ${p.releaseHours} h before to: ${kindList(p.releaseTo, "en")}`)
    : "";
  return kindList(p.accepts, locale) + open;
}
type BranchPlaces = Record<string, { regular: number; urgent: number }>;

function Prices({ branches, prices, seats, places }: { branches: Branch[]; prices: Price[]; seats: OnlineSeats; places: BranchPlaces }) {
  const [seatsOpen, setSeatsOpen] = useState(false);
  const [placesEdit, setPlacesEdit] = useState<Branch | null>(null);
  const locale = useLocale();
  const [edit, setEdit] = useState<{ b: Branch; vt: string } | null>(null);
  const get = (b: string, vt: string) => prices.find((x) => x.branchId === b && x.visitType === vt);
  return (
    <section className="card p-4 sm:p-5">
      <h2 className="text-lg font-bold">{L(locale, "الأسعار وعدد الأماكن", "Prices and places")}</h2>
      <p className="mb-2 text-sm text-muted">{L(locale, "السعر الجديد يُطبق على الحجوزات الجديدة فقط. عدد الأماكن يُحدَّد هنا، وصفحة «المواعيد» للأيام والأوقات فقط.", "A new price applies to new bookings only. The number of places is set here; the Schedule page is for days and times only.")}</p>
      {branches.filter((b) => b.active && b.isOnline).map((b) => (
        <div key={b.id} className="mt-3 rounded-2xl bg-paper px-4 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
            <p className="font-bold">{locale === "en" ? b.nameEn : b.nameAr}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSeatsOpen(true)}>{L(locale, "تعديل الأماكن والأسعار", "Edit places and prices")}</button>
          </div>
          <p className="text-xs text-muted">{L(locale, "كل يوم أونلاين فيه نفس الأماكن. لكل مكان من يحق له حجزه، والمريض يدفع سعر فئته أيًّا كان المكان.", "Every online day has the same places. Each place says who may book it; a patient pays their own group's price whichever place they get.")}</p>
          <SettingRow label={L(locale, "عدد الأماكن في اليوم", "Places per day")} value={seats.places.length} />
          {seats.places.map((p, i) => <SettingRow key={i} label={L(locale, `المكان ${i + 1}`, `Place ${i + 1}`)} value={<span className="text-sm">{placeLine(p, locale)}</span>} />)}
          <p className="pt-3 text-sm font-bold">{L(locale, "سعر كل فئة", "Price of each group")}</p>
          {KINDS.map(([k]) => <SettingRow key={k} label={kindName(k, locale)} value={money(seats.prices[k], locale)} />)}
          <div className="py-3"><p className="text-sm text-muted">{L(locale, "الطوارئ", "Emergencies")}</p><p className="text-sm">{L(locale, "تُتفق بالهاتف خارج النظام، وتسجلها يارا من «حجز يدوي» في أي يوم ووقت بالمبلغ المتفق عليه.", "Agreed by phone outside the system; recorded by staff from Manual booking at any day and time with the agreed amount.")}</p></div>
        </div>
      ))}
      {seatsOpen && <SeatsSheet seats={seats} onClose={() => setSeatsOpen(false)} />}
      {branches.filter((b) => b.active && !b.isOnline).map((b) => {
        const pl = places[b.id] ?? { regular: 0, urgent: 0 }, urgentOffered = get(b.id, "urgent")?.offered !== false;
        return (
          <div key={b.id} className="mt-3 rounded-2xl bg-paper px-4">
            <p className="pt-3 font-bold">{locale === "en" ? b.nameEn : b.nameAr}</p>
            {["regular", "urgent"].map((vt) => {
              const x = get(b.id, vt);
              return <SettingRow key={vt} label={vt === "urgent" ? L(locale, "كشف مستعجل", "Urgent visit") : L(locale, "كشف عادي", "Regular visit")}
                value={x?.offered === false ? <span className="text-muted">{L(locale, "غير متاح", "Not offered")}</span> : money(x?.price ?? 0, locale)} onEdit={() => setEdit({ b, vt })} />;
            })}
            <SettingRow label={L(locale, "عدد الأماكن في كل فترة", "Places in each period")}
              value={urgentOffered ? L(locale, `${pl.regular} عادي + ${pl.urgent} مستعجل`, `${pl.regular} regular + ${pl.urgent} urgent`) : L(locale, `${pl.regular} كشف`, `${pl.regular} visits`)} onEdit={() => setPlacesEdit(b)} />
          </div>
        );
      })}
      {edit && <PriceSheet b={edit.b} vt={edit.vt} cur={get(edit.b.id, edit.vt)} onClose={() => setEdit(null)} />}
      {placesEdit && <BranchPlacesSheet b={placesEdit} cur={places[placesEdit.id] ?? { regular: 13, urgent: 2 }} urgentOffered={get(placesEdit.id, "urgent")?.offered !== false} onClose={() => setPlacesEdit(null)} />}
    </section>
  );
}

const dayLabel = (d: string, locale: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(d + "T12:00:00Z"));
type PlaceWarn = { date: string; startTime: string; booked: number; capacity: number };

/** Places in every period of a clinic branch. */
function BranchPlacesSheet({ b, cur, urgentOffered, onClose }: { b: Branch; cur: { regular: number; urgent: number }; urgentOffered: boolean; onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty(cur); const { save, pending, view } = useSave();
  const [warnings, setWarnings] = useState<PlaceWarn[] | null>(null);
  return (
    <Sheet open title={`${L(locale, "عدد الأماكن في كل فترة", "Places in each period")} — ${locale === "en" ? b.nameEn : b.nameAr}`} onClose={onClose} dirty={dirty && !warnings}
      footer={warnings ? <button type="button" className="btn btn-primary w-full" onClick={onClose}>{L(locale, "تم", "Done")}</button>
        : <SaveBar pending={pending} disabled={v.regular + v.urgent < 1} onCancel={onClose} onSave={() => save(() => S.saveBranchPlacesAction(b.id, v.regular, v.urgent), (d) => { const w = (d as { warnings?: PlaceWarn[] } | undefined)?.warnings ?? []; if (w.length) setWarnings(w); else onClose(); })} />}>
      {!warnings && <>
        <Stepper label={L(locale, "عدد الكشف العادي", "Regular places")} value={v.regular} onChange={(x) => setV({ ...v, regular: x })} />
        {urgentOffered && <Stepper label={L(locale, "عدد الكشف المستعجل", "Urgent places")} value={v.urgent} onChange={(x) => setV({ ...v, urgent: x })} />}
        <p className="text-sm text-muted">{L(locale, "يُطبق على كل فترات هذا الفرع القادمة. اليوم الذي غيّرت عدده من «الاستثناءات» يبقى كما هو، ومن حجز لا يفقد مكانه.", "Applies to every upcoming period of this branch. A day whose number you changed under Exceptions stays as it is, and nobody booked loses a place.")}</p>
        {view}
      </>}
      {warnings && (
        <div className="rounded-2xl border border-warn/30 bg-warn-soft p-4 text-sm text-warn">
          <p className="font-bold">{L(locale, "تم الحفظ. تنبيه: المحجوز أكثر من العدد الجديد في هذه الأيام", "Saved. Note: more bookings than the new number on these dates")}</p>
          <ul className="mt-2 list-disc space-y-1 ps-5">{warnings.map((w) => <li key={w.date + w.startTime}>{dayLabel(w.date, locale)} · {fmt12(w.startTime, locale)}: {L(locale, `${w.booked} محجوز و${w.capacity} مكان`, `${w.booked} booked, ${w.capacity} places`)}</li>)}</ul>
          <p className="mt-2">{L(locale, "كل المحجوزين باقون في أماكنهم، ولن يُقبل حجز جديد في هذه الفترات حتى يقل العدد.", "Everyone booked keeps their place; no new bookings are taken in these periods until the number drops.")}</p>
        </div>
      )}
    </Sheet>
  );
}

const num = (x: string, max: number) => Math.max(0, Math.min(max, Math.round(Number(x) || 0)));
const NEW_PLACE: OnlinePlace = { accepts: ["egypt", "egyptianAbroad", "foreignAbroad"], releaseHours: 0, releaseTo: [] };
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={cn("rounded-full border px-3 py-2 text-sm font-semibold", on ? "border-crimson bg-blush text-crimson" : "border-line text-ink-soft")}>{on ? "✓ " : ""}{children}</button>;
}
type Conflict = { date: string; startTime: string; booked: number; left: number };

/** Online places in three steps: how many and the prices → who may take each place → check and save. */
function SeatsSheet({ seats, onClose }: { seats: OnlineSeats; onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty(seats); const { save, pending, view } = useSave();
  const [step, setStep] = useState(1);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const setCount = (n: number) => setV({ ...v, places: n > v.places.length ? [...v.places, ...Array.from({ length: n - v.places.length }, () => ({ ...NEW_PLACE }))] : v.places.slice(0, n) });
  const setPlace = (i: number, p: OnlinePlace) => { setConflicts(null); setV({ ...v, places: v.places.map((x, j) => (j === i ? p : x)) }); };
  const toggle = (list: SeatKind[], k: SeatKind) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);
  const empty = v.places.some((p) => !p.accepts.length);
  const submit = (force: boolean) => save(() => S.saveOnlineSeatsAction(v, force), (d) => {
    const c = (d as { conflicts?: Conflict[] } | undefined)?.conflicts ?? [];
    if (c.length) setConflicts(c); else onClose();
  }, undefined);
  // what the first patient of each group is offered on a day nobody booked yet: long before, and after empty places open
  const now = new Date(), far = new Date(now.getTime() + 60 * 86_400_000), near = new Date(now.getTime() + 3_600_000);
  const offer = (g: SeatKind, at: Date) => {
    const o = pickSeat(v, g, {}, at, now);
    return !o ? L(locale, "لا يجد مكانًا", "no place") : o.visitType === "urgent" ? L(locale, `مستعجل بـ ${money(o.price, "ar")}`, `urgent at ${money(o.price, "en")}`) : L(locale, `عادي بـ ${money(o.price, "ar")}`, `regular at ${money(o.price, "en")}`);
  };
  const anyRelease = v.places.some((p) => p.releaseHours > 0 && p.releaseTo.length);
  const takesUrgent = v.places.some((p) => p.accepts.includes("urgent"));
  const noPlace = GROUPS.filter((g) => !v.places.some((p) => p.accepts.includes(g)));
  const back = <button type="button" className="btn btn-secondary" onClick={() => { setConflicts(null); setStep(step - 1); }}>{L(locale, "رجوع", "Back")}</button>;
  const footer = step === 1 ? <div className="flex gap-2"><button type="button" className="btn btn-primary flex-1" onClick={() => setStep(2)}>{L(locale, "التالي: من يأخذ كل مكان", "Next: who takes each place")}</button><button type="button" className="btn btn-secondary" onClick={onClose}>{L(locale, "إلغاء", "Cancel")}</button></div>
    : step === 2 ? <div className="flex gap-2"><button type="button" className="btn btn-primary flex-1" disabled={empty} onClick={() => setStep(3)}>{L(locale, "التالي: مراجعة", "Next: review")}</button>{back}</div>
    : <div className="flex gap-2"><button type="button" className="btn btn-primary flex-1" disabled={pending || empty} onClick={() => submit(!!conflicts)}>
        {pending && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
        {conflicts ? L(locale, "احفظ على أي حال", "Save anyway") : L(locale, "حفظ", "Save")}</button>{back}</div>;
  return (
    <Sheet open title={`${L(locale, "أماكن الأونلاين وأسعارها", "Online places and prices")} · ${L(locale, `خطوة ${step} من 3`, `step ${step} of 3`)}`} onClose={onClose} dirty={dirty} footer={footer}>
      {step === 1 && <>
        <Stepper label={L(locale, "عدد أماكن الأونلاين في اليوم", "Online places per day")} value={v.places.length} min={1} max={20} onChange={setCount} />
        <p className="text-xs text-muted">{L(locale, "العدد يُكتب هنا مرة واحدة، ثم تحدد في الخطوة التالية من يحق له كل مكان، فلا يمكن أن يزيد المجموع عنه.", "The number is written once here; in the next step you say who may take each place, so the total can never exceed it.")}</p>
        <p className="mt-4 font-semibold">{L(locale, "سعر كل فئة", "Price of each group")}</p>
        {KINDS.map(([k]) => (
          <label key={k} className="grid grid-cols-[1fr_8rem] items-center gap-2 border-b border-line py-2">
            <span className="text-sm font-semibold">{kindName(k, locale)}</span>
            <input type="number" inputMode="numeric" min={0} step={100} className="input" aria-label={kindName(k, locale)} value={v.prices[k]} onChange={(e) => setV({ ...v, prices: { ...v.prices, [k]: num(e.target.value, 1_000_000) } })} />
          </label>
        ))}
        <p className="text-xs text-muted">{L(locale, "المريض يدفع سعر فئته أيًّا كان المكان الذي يأخذه. والمستعجل لا يقل أبدًا عن سعر فئة المريض.", "A patient pays their own group's price whichever place they get. An urgent booking never costs less than the patient's own group.")}</p>
      </>}
      {step === 2 && <>
        <p className="text-sm text-muted">{L(locale, "اختر لكل مكان من يحق له حجزه (يمكن اختيار أكثر من فئة). ثم اختر، إن أردت، لمن يُفتح المكان إذا لم يحجزه أحد وقبل الموعد بكم ساعة.", "For each place choose who may book it (more than one group is fine). Then, if you like, choose who it opens to when nobody booked it, and how many hours before.")}</p>
        {v.places.map((p, i) => {
          const others = KINDS.filter(([k]) => !p.accepts.includes(k));
          return (
            <div key={i} className="mt-3 rounded-2xl border border-line p-3">
              <p className="font-bold">{L(locale, `المكان ${i + 1}`, `Place ${i + 1}`)}</p>
              <p className="mt-2 text-sm text-muted">{L(locale, "من يحق له حجزه؟", "Who may book it?")}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {KINDS.map(([k]) => <Chip key={k} on={p.accepts.includes(k)} onClick={() => { const accepts = toggle(p.accepts, k); setPlace(i, { ...p, accepts, releaseTo: p.releaseTo.filter((x) => !accepts.includes(x)) }); }}>{kindName(k, locale)} · {money(v.prices[k], locale)}</Chip>)}
              </div>
              {!p.accepts.length && <p className="mt-1 text-sm font-semibold text-err">{L(locale, "اختر فئة واحدة على الأقل.", "Choose at least one group.")}</p>}
              {others.length > 0 && <>
                <Toggle label={L(locale, "إن لم يحجزه أحد يُفتح لغيرهم", "If nobody books it, open it to others")} checked={p.releaseHours > 0} onChange={(o) => setPlace(i, { ...p, releaseHours: o ? 48 : 0, releaseTo: o ? p.releaseTo : [] })} />
                {p.releaseHours > 0 && <>
                  <label className="mt-1 block"><span className="text-sm text-muted">{L(locale, "قبل الموعد بكم ساعة؟", "How many hours before?")}</span>
                    <input type="number" inputMode="numeric" min={1} max={720} className="input mt-1" value={p.releaseHours} onChange={(e) => setPlace(i, { ...p, releaseHours: Math.max(1, num(e.target.value, 720)) })} /></label>
                  <p className="mt-2 text-sm text-muted">{L(locale, "يُفتح لـ", "Opens to")}</p>
                  <div className="mt-1 flex flex-wrap gap-2">{others.map(([k]) => <Chip key={k} on={p.releaseTo.includes(k)} onClick={() => setPlace(i, { ...p, releaseTo: toggle(p.releaseTo, k) })}>{kindName(k, locale)}</Chip>)}</div>
                  {v.places.length > 1 && <button type="button" className="btn btn-ghost btn-sm mt-2 text-crimson" onClick={() => setV({ ...v, places: v.places.map((x) => ({ ...x, releaseHours: p.releaseHours, releaseTo: p.releaseTo.filter((k) => !x.accepts.includes(k)) })) })}>{L(locale, "طبّق قاعدة الفتح هذه على كل الأماكن", "Use this opening rule for every place")}</button>}
                </>}
              </>}
            </div>
          );
        })}
      </>}
      {step === 3 && <>
        <p className="font-semibold">{L(locale, `${v.places.length} أماكن في كل يوم أونلاين`, `${v.places.length} places on every online day`)}</p>
        <ul className="mt-1 space-y-1 text-sm">{v.places.map((p, i) => <li key={i} className="rounded-xl bg-paper px-3 py-2"><b>{L(locale, `المكان ${i + 1}: `, `Place ${i + 1}: `)}</b>{placeLine(p, locale)}</li>)}</ul>
        <p className="mt-4 font-semibold">{L(locale, "جرّب كمريض: أول من يحجز في يوم فارغ", "Try it as a patient: the first to book on an empty day")}</p>
        <div className="mt-1 overflow-x-auto"><table className="table w-full text-sm">
          <thead><tr><th>{L(locale, "الفئة", "Group")}</th><th>{L(locale, "قبل الموعد بمدة", "Well before")}</th>{anyRelease && <th>{L(locale, "بعد فتح الأماكن الفارغة", "After empty places open")}</th>}</tr></thead>
          <tbody>{GROUPS.map((g) => <tr key={g}><td>{kindName(g, locale)}</td><td>{offer(g, far)}</td>{anyRelease && <td>{offer(g, near)}</td>}</tr>)}</tbody>
        </table></div>
        {noPlace.length > 0 && (
          <div className="mt-3 rounded-2xl border border-warn/30 bg-warn-soft p-3 text-sm text-warn">
            {noPlace.map((g) => <p key={g}>{takesUrgent
              ? L(locale, `لا يوجد مكان مخصص لـ «${kindName(g, "ar")}»: سيُعرض عليهم الحجز المستعجل فقط.`, `No place is set for “${kindName(g, "en")}”: they will be offered urgent bookings only.`)
              : L(locale, `لا يوجد مكان لـ «${kindName(g, "ar")}»: لن يستطيعوا الحجز إلا إذا فُتح لهم مكان فارغ.`, `No place for “${kindName(g, "en")}”: they cannot book unless an empty place opens to them.`)}</p>)}
          </div>
        )}
        {conflicts && (
          <div className="mt-3 rounded-2xl border border-warn/30 bg-warn-soft p-3 text-sm text-warn">
            <p className="font-bold">{L(locale, "لم يُحفظ بعد: في هذه الأيام حجوزات لا يكفيها التقسيم الجديد", "Not saved yet: these days have bookings the new places do not cover")}</p>
            <ul className="mt-2 list-disc space-y-1 ps-5">{conflicts.map((c) => <li key={c.date + c.startTime}>{dayLabel(c.date, locale)}: {L(locale, `${c.booked} محجوز، منهم ${c.left} بلا مكان في التقسيم الجديد`, `${c.booked} booked, ${c.left} without a place in the new split`)}</li>)}</ul>
            <p className="mt-2">{L(locale, "لو حفظت على أي حال: كل من حجز يبقى في موعده، ولا يُقبل حجز جديد في تلك الأيام حتى يقل العدد.", "If you save anyway: everyone booked keeps their appointment, and no new booking is taken on those days until the number drops.")}</p>
          </div>
        )}
        <p className="mt-3 text-xs text-muted">{L(locale, "يُطبق على كل أيام الأونلاين القادمة. اليوم الذي غيّرت عدد أماكنه من «الاستثناءات» يبقى بعدده.", "Applies to every upcoming online day. A day whose number of places you changed under Exceptions keeps its number.")}</p>
        {view}
      </>}
    </Sheet>
  );
}

function PriceSheet({ b, vt, cur, onClose }: { b: Branch; vt: string; cur?: Price; onClose: () => void }) {
  const locale = useLocale();
  const { v, setV, dirty } = useDirty({ price: cur?.price ?? 0, offered: cur?.offered ?? true });
  const { save, pending, view } = useSave();
  return (
    <Sheet open title={`${vt === "emergency" ? L(locale, "سعر الطوارئ", "Emergency price") : vt === "urgent" ? L(locale, "سعر الكشف المستعجل", "Urgent price") : L(locale, "سعر الكشف", "Visit price")} — ${locale === "en" ? b.nameEn : b.nameAr}`} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => S.savePriceAction(b.id, vt, v.price, v.offered), onClose)} />}>
      <label className="block"><span className="label">{L(locale, "السعر بالجنيه", "Price in EGP")}</span>
        <input type="number" inputMode="numeric" min={0} step={50} className="input mt-1 text-2xl font-bold" value={v.price} onChange={(e) => setV({ ...v, price: Math.max(0, Number(e.target.value) || 0) })} /></label>
      {vt === "urgent" && <Toggle label={L(locale, "الكشف المستعجل متاح في هذا الفرع", "Urgent visits offered here")} checked={v.offered} onChange={(o) => setV({ ...v, offered: o })} />}
      {view}
    </Sheet>
  );
}

/* ---------------- The doctor's own decisions (Owner only) ---------------- */
const WEEKDAYS: [string, string][] = [["الأحد", "Sunday"], ["الاثنين", "Monday"], ["الثلاثاء", "Tuesday"], ["الأربعاء", "Wednesday"], ["الخميس", "Thursday"], ["الجمعة", "Friday"], ["السبت", "Saturday"]];
const hourLabel = (h: number, locale: string) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? L(locale, "ص", "AM") : L(locale, "م", "PM")}`;
const DIGEST_PARTS: [DigestSection, string, string, string, string][] = [
  ["visits", "الزيارات", "Visits", "من حضروا، والكشف الأول والمتابعة، وعدد كل مكان.", "Who came, first visits and follow-ups, and the count per place."],
  ["absent", "الغياب", "Absences", "من حجزوا ولم يحضروا.", "Booked but did not come."],
  ["money", "الدخل", "Income", "المدفوعات المستلمة والمبالغ المرتجعة وزيارات المجاملة.", "Payments received, money returned and courtesy visits."],
  ["progress", "تقييم التحسّن", "Progress answers", "كم مريضًا أجاب ومتوسط تحسّنهم، وأسماء من قالوا إنهم أسوأ.", "How many answered and their average, and the names of those who said they feel worse."],
  ["upcoming", "الأسبوع القادم", "Next week", "الحجوزات المؤكدة حتى الآن لكل يوم ومكان.", "Bookings confirmed so far, per day and place."],
];
function DoctorRules({ rules, report, weekly, branches, open }: { rules: ClinicRules; report: MonthlyReport; weekly: WeeklyDigest; branches: Branch[]; open: Record<string, number> }) {
  const locale = useLocale(); const { save, pending, view } = useSave();
  const setRule = (k: keyof ClinicRules, on: boolean) => save(() => S.saveClinicRulesAction({ ...rules, [k]: on }), undefined, L(locale, "تم الحفظ", "Saved"));
  const setQuestionsSection = (on: boolean) => {
    if (!on && !confirm(L(locale, "إزالة قسم «أسئلة وإجابات» كله من الموقع؟ يمكن إرجاعه في أي وقت.", "Take the whole Questions & answers section off the site? It can be brought back at any time."))) return;
    setRule("siteQuestions", on);
  };
  const setWeekly = (patch: Partial<WeeklyDigest>) => save(() => S.saveWeeklyDigestAction({ ...weekly, ...patch }), undefined, L(locale, "تم الحفظ", "Saved"));
  const toggleBranch = (b: Branch, on: boolean) => {
    if (!on && !confirm(L(locale, `إيقاف «${b.nameAr}»؟ لن يستطيع أحد الحجز فيه بعد ذلك.`, `Close "${b.nameEn}"? Nobody can book there afterwards.`))) return;
    save(() => S.setBranchActiveAction(b.id, on), undefined, on ? L(locale, "تم التشغيل", "Turned on") : L(locale, "تم الإيقاف", "Closed"));
  };
  return (
    <div className="space-y-4">
      {view}
      <section className="card space-y-2 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{L(locale, "شاشة العيادة واستمارات الزيارة", "Clinic screen and visit forms")}</h2>
        <Toggle label={L(locale, "تسجيل «تم» و«غائب» من شاشة عيادة اليوم", "Mark Done and Absent on the clinic-day screen")} checked={rules.markAttendance} disabled={pending} onChange={(o) => setRule("markAttendance", o)}
          hint={L(locale, "يسجّلها الطبيب، أو من تعطيه صلاحية «شاشة عيادة اليوم» من صفحة الموظفين.", "Marked by the doctor, or anyone given the clinic-day permission on the Staff page.")} />
        <Toggle label={L(locale, "استمارات الزيارة للمرضى", "Visit forms for patients")} checked={rules.visitForms} disabled={pending} onChange={(o) => setRule("visitForms", o)}
          hint={L(locale, "عند الإيقاف تعود الاستمارات ورقية: لا تُطلب من المرضى ولا تظهر في أي مكان.", "When off, forms go back to paper: patients are not asked and nothing is shown.")} />
      </section>
      <section className="card space-y-2 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{L(locale, "أقسام الموقع", "Site sections")}</h2>
        <Toggle label={L(locale, "قسم «أسئلة وإجابات» في الموقع", "The Questions & answers section on the site")} checked={rules.siteQuestions} disabled={pending} onChange={setQuestionsSection}
          hint={L(locale, "عند الإيقاف يعود الموقع بلا أسئلة: يختفي الرابط من القائمة، وقائمة الأسئلة من الصفحة الرئيسية، وصفحات الأسئلة كلها. لا يُحذف شيء، وتعود كلها عند التشغيل.", "When off, the site goes back to having no questions: the menu link, the list on the home page and every question page disappear. Nothing is deleted, and it all comes back when turned on.")} />
      </section>
      <section className="card space-y-2 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{L(locale, "الفروع ونظام الأونلاين", "Branches and online consultations")}</h2>
        <p className="text-sm text-muted">{L(locale, "لا يمكن إيقاف فرع أو نظام الأونلاين وفيه حجوزات قادمة: انقلوها أو ألغوها وأرجعوا المبالغ أولًا.", "A branch, or online consultations, cannot be closed while it has upcoming bookings: move them, or cancel and refund them first.")}</p>
        {branches.map((b) => (
          <Toggle key={b.id} label={b.isOnline ? L(locale, `نظام الأونلاين (${b.nameAr})`, `Online consultations (${b.nameEn})`) : L(locale, b.nameAr, b.nameEn)} checked={b.active} disabled={pending} onChange={(o) => toggleBranch(b, o)}
            hint={open[b.id] ? L(locale, `فيه ${open[b.id]} حجز قادم`, `${open[b.id]} upcoming bookings`) : L(locale, "لا توجد حجوزات قادمة", "No upcoming bookings")} />
        ))}
      </section>
      <section className="card space-y-3 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{L(locale, "الملخص الأسبوعي", "Weekly summary")}</h2>
        <Toggle label={L(locale, "إرسال ملخص الأسبوع إلى بريدي", "E-mail me a summary of the week")} checked={weekly.enabled} disabled={pending} onChange={(o) => setWeekly({ enabled: o })}
          hint={L(locale, "يُرسل إلى حساب الطبيب فقط، ويغطي الأيام السبعة السابقة ليوم الإرسال.", "Sent to the doctor's account only. It covers the seven days before the day it is sent.")} />
        {weekly.enabled && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-semibold">{L(locale, "يوم الإرسال", "Day")}
                <select className="input mt-1" value={weekly.day} disabled={pending} onChange={(e) => setWeekly({ day: Number(e.target.value) })}>
                  {WEEKDAYS.map(([ar, en], i) => <option key={i} value={i}>{L(locale, ar, en)}</option>)}
                </select>
              </label>
              <label className="block text-sm font-semibold">{L(locale, "الساعة (بتوقيت القاهرة)", "Hour (Cairo time)")}
                <select className="input mt-1" value={weekly.hour} disabled={pending} onChange={(e) => setWeekly({ hour: Number(e.target.value) })}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h, locale)}</option>)}
                </select>
              </label>
            </div>
            <fieldset>
              <legend className="text-sm font-semibold">{L(locale, "ماذا يحتوي؟", "What it holds")}</legend>
              <div className="mt-1 space-y-1">
                {DIGEST_PARTS.map(([key, ar, en, hintAr, hintEn]) => (
                  <label key={key} className="flex items-start gap-2 rounded-xl px-1 py-1.5 text-sm">
                    <input type="checkbox" className="mt-1 h-4 w-4 accent-crimson" checked={weekly.sections[key] ?? true} disabled={pending} onChange={(e) => setWeekly({ sections: { ...weekly.sections, [key]: e.target.checked } })} />
                    <span><span className="font-semibold">{L(locale, ar, en)}</span><span className="block text-xs text-muted">{L(locale, hintAr, hintEn)}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        )}
      </section>
      <section className="card space-y-3 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{L(locale, "التقرير الشهري", "Monthly report")}</h2>
        <Toggle label={L(locale, "إرسال التقرير الشهري إلى بريدي", "E-mail me the monthly report")} checked={report.enabled} disabled={pending}
          onChange={(o) => save(() => S.saveMonthlyReportAction({ ...report, enabled: o }), undefined, L(locale, "تم الحفظ", "Saved"))}
          hint={L(locale, "يُرسل إلى حساب الطبيب فقط، على البريد المسجّل وقت الإرسال.", "Sent to the doctor's account only, at the address on file when it is sent.")} />
        {report.enabled && (
          <fieldset>
            <legend className="text-sm font-semibold">{L(locale, "متى يصل؟", "When it arrives")}</legend>
            <div className="mt-1 space-y-1">
              {([
                ["month_start", "أول كل شهر، في رسالة مستقلة", "On the 1st of each month, as its own e-mail", "الشهر الماضي كاملًا: الزيارات والإيرادات والمرتبات والمصاريف وصافي الربح.", "The whole of last month: visits, income, salaries, expenses and net profit."],
                ["with_weekly", "مع الملخص الأسبوعي", "With the weekly summary", "كل ملخص أسبوعي يحمل معه أرقام آخر أربعة أسابيع مجموعة (هذا الأسبوع والثلاثة قبله)، ولا تصل رسالة أول الشهر. صافي الربح بعد المرتبات والمصاريف يبقى في صفحة «الأرباح» لأنه يُحسب بالشهر الميلادي.", "Each weekly summary also carries the last four weeks added up (this week and the three before it), and no e-mail comes on the 1st. Net profit after salaries and expenses stays on the Profit page, as it is worked out by calendar month."],
              ] as const).map(([mode, ar, en, hintAr, hintEn]) => (
                <label key={mode} className={cn("flex items-start gap-2 rounded-xl px-1 py-1.5 text-sm", mode === "with_weekly" && !weekly.enabled && "opacity-60")}>
                  <input type="radio" name="monthly-mode" className="mt-1 h-4 w-4 accent-crimson" checked={report.mode === mode} disabled={pending || (mode === "with_weekly" && !weekly.enabled)}
                    onChange={() => save(() => S.saveMonthlyReportAction({ ...report, mode }), undefined, L(locale, "تم الحفظ", "Saved"))} />
                  <span><span className="font-semibold">{L(locale, ar, en)}</span><span className="block text-xs text-muted">{L(locale, hintAr, hintEn)}</span></span>
                </label>
              ))}
            </div>
            {report.mode === "with_weekly" && !weekly.enabled && <p className="mt-1 text-xs text-warn">{L(locale, "الملخص الأسبوعي متوقف الآن، فسيصل التقرير أول كل شهر إلى أن تعيد تشغيله.", "The weekly summary is off, so the report arrives on the 1st until you turn it back on.")}</p>}
          </fieldset>
        )}
      </section>
    </div>
  );
}

/* ---------------- Branches ---------------- */
function Branches({ branches }: { branches: Branch[] }) {
  const locale = useLocale();
  const [edit, setEdit] = useState<Branch | "new" | null>(null);
  return (
    <section className="card p-4 sm:p-5">
      <div className="mb-2 flex items-center justify-between"><h2 className="text-lg font-bold">{L(locale, "الفروع", "Branches")}</h2>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdit("new")}>+ {L(locale, "فرع جديد", "New branch")}</button></div>
      {branches.map((b) => (
        <SettingRow key={b.id} label={b.active ? (b.isOnline ? L(locale, "أونلاين", "Online") : L(locale, "عيادة", "Clinic")) : L(locale, "موقوف", "Inactive")}
          value={<>{locale === "en" ? b.nameEn : b.nameAr}<span className="block text-sm font-normal text-muted">{locale === "en" ? b.addressEn : b.addressAr}</span></>} onEdit={() => setEdit(b)} />
      ))}
      {edit && <BranchSheet b={edit === "new" ? null : edit} sort={branches.length + 1} onClose={() => setEdit(null)} />}
    </section>
  );
}
function BranchSheet({ b, sort, onClose }: { b: Branch | null; sort: number; onClose: () => void }) {
  const locale = useLocale();
  const { v, setV, dirty } = useDirty({ slug: b?.slug ?? "", nameAr: b?.nameAr ?? "", nameEn: b?.nameEn ?? "", addressAr: b?.addressAr ?? "", addressEn: b?.addressEn ?? "", landmarksAr: b?.landmarksAr ?? "", landmarksEn: b?.landmarksEn ?? "", mapUrl: b?.mapUrl ?? "", isOnline: b?.isOnline ?? false, active: b?.active ?? true, sort: b?.sort ?? sort });
  const { save, pending, view } = useSave();
  const [pr, setPr] = useState({ regular: 0, urgent: 0 });
  const F = (k: keyof typeof v, label: string, ltr = false) => (
    <label className="block"><span className="label">{label}</span><input className="input mt-1" dir={ltr ? "ltr" : undefined} value={String(v[k])} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
  );
  return (
    <Sheet open title={b ? L(locale, "تعديل الفرع", "Edit branch") : L(locale, "فرع جديد", "New branch")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => S.saveBranchAction(b?.id ?? null, { ...v, slug: v.slug || `branch-${Date.now().toString(36)}`, mapUrl: v.mapUrl || null }, b ? undefined : { regular: pr.regular, urgent: pr.urgent || null }), onClose)} />}>
      {F("nameAr", "اسم الفرع بالعربية")}{F("nameEn", "Branch name in English", true)}
      {F("addressAr", "العنوان بالعربية")}{F("addressEn", "Address in English", true)}
      {F("landmarksAr", "علامة مميزة بجوار العيادة")}{F("landmarksEn", "Landmark in English", true)}
      {F("mapUrl", L(locale, "رابط خرائط جوجل", "Google Maps link"), true)}
      {!b && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="label">{L(locale, "سعر الكشف العادي", "Regular visit price")}</span>
            <input type="number" inputMode="numeric" min={0} step={50} className="input mt-1" value={pr.regular} onChange={(e) => setPr({ ...pr, regular: Math.max(0, Number(e.target.value) || 0) })} /></label>
          <label className="block"><span className="label">{L(locale, "سعر الكشف المستعجل (صفر = غير متاح)", "Urgent price (0 = not offered)")}</span>
            <input type="number" inputMode="numeric" min={0} step={50} className="input mt-1" value={pr.urgent} onChange={(e) => setPr({ ...pr, urgent: Math.max(0, Number(e.target.value) || 0) })} /></label>
        </div>
      )}
      {b && <p className="text-xs text-muted">{L(locale, "أسعار الفرع من تبويب «الأسعار». إيقاف الفرع أو تشغيله من تبويب «قرارات الطبيب» للطبيب وحده.", "Prices are on the Prices tab. Only the doctor opens or closes a branch, from the Doctor's rules tab.")}</p>}
      {!b && <p className="text-xs text-muted">{L(locale, "بعد الحفظ أضيفوا مواعيد الفرع من صفحة «المواعيد».", "After saving, add the branch's periods on the Schedule page.")}</p>}
      {view}
    </Sheet>
  );
}

/* ---------------- Payment methods (switches save immediately) ---------------- */
function GatewayReady({ s }: { s: GatewayStatus }) {
  const locale = useLocale();
  const missing = s.keys.filter((k) => !k.set).length;
  const copy = (t: string) => { void navigator.clipboard?.writeText(t); };
  const Url = ({ label, url }: { label: string; url: string }) => (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted">{label}</span>
      <code dir="ltr" className="rounded bg-paper px-2 py-0.5 text-xs break-all">{url}</code>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => copy(url)}>{L(locale, "نسخ", "Copy")}</button>
    </div>
  );
  return (
    <div className="space-y-2 rounded-xl border border-line p-3">
      <p className="text-sm font-semibold">
        {s.live
          ? (missing ? L(locale, "الدفع الحقيقي مفعّل لكن ينقصه مفاتيح — لن يعمل حتى تُضاف.", "Live payments are on but keys are missing — they will not work until added.")
            : L(locale, "الدفع الحقيقي مفعّل وجاهز.", "Live payments are on and ready."))
          : L(locale, "وضع التجربة: لا يُخصم أي مبلغ حقيقي.", "Test mode: no real money is charged.")}
      </p>
      <ul className="grid gap-1 text-sm sm:grid-cols-2">
        {s.keys.map((k) => <li key={k.key} className={k.set ? "text-ok" : "text-muted"}>{k.set ? "✓" : "—"} <span dir="ltr">{k.key}</span></li>)}
      </ul>
      <Url label={L(locale, "عنوان إشعار العمليات:", "Transaction processed callback:")} url={s.callbackUrl} />
      <Url label={L(locale, "عنوان العودة بعد الدفع:", "Transaction response callback:")} url={s.returnUrl} />
    </div>
  );
}

function Methods({ methods, transfer, status }: { methods: Method[]; transfer: Transfer; status: GatewayStatus }) {
  const locale = useLocale();
  const { save, pending, view } = useSave();
  const [tr, setTr] = useState(false);
  const [lim, setLim] = useState(false);
  const [intl, setIntl] = useState(false);
  const on = (m: Method, v: boolean) => {
    if (v && !m.instant && !confirm(L(locale, "هذه الطريقة غير فورية: سيبقى مكان المريض محجوزًا حتى انتهاء مرجع الدفع. هل تريد تفعيلها؟", "This method is not instant: the place stays held until the payment reference expires. Turn it on?"))) return;
    save(() => S.saveMethodAction(m.key, { enabled: v, instructionsAr: m.instructionsAr, instructionsEn: m.instructionsEn }), undefined, v ? L(locale, "تم التفعيل", "Turned on") : L(locale, "تم الإيقاف", "Turned off"));
  };
  const manual = methods.filter((m) => m.channel === "manual");
  const gateway = methods.filter((m) => m.channel === "gateway");
  const im = methods.find((m) => m.key === "international_transfer");
  return (
    <div className="space-y-4">
      {view}
      <section className="card space-y-2 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{L(locale, "التحويل اليدوي", "Manual transfer")}</h2>
        <SettingRow label={L(locale, "رقم التحويل واسم الحساب (إنستاباي / فودافون كاش)", "Transfer number and account name")} value={<span dir="ltr">{transfer.number} — {transfer.accountName}</span>} onEdit={() => setTr(true)} />
        <SettingRow label={L(locale, "رقم واتساب لاستلام صور التحويل", "WhatsApp number for transfer screenshots")} value={<span dir="ltr">{transfer.whatsapp}</span>} onEdit={() => setTr(true)} />
        <SettingRow label={L(locale, "التحويل متاح للمرضى فقط من الساعة (وردية يارا)", "Transfers offered only between (Yara's shift)")} value={`${fmt12(transfer.windowOpen, locale)} – ${fmt12(transfer.windowClose, locale)}`} onEdit={() => setTr(true)} />
        <p className="text-xs text-muted">{L(locale, "خارج هذه الساعات يظهر للمرضى الدفع الإلكتروني فقط (Paymob)، لأنه يتأكد من الدفع ويؤكد الحجز تلقائيًا.", "Outside these hours patients only see online payment (Paymob), which confirms automatically.")}</p>
        <SettingRow label={L(locale, "مهلة رفع الإيصال ورقم العملية", "Time to upload the receipt and reference")} value={L(locale, `${transfer.receiptWindowMin} دقيقة`, `${transfer.receiptWindowMin} minutes`)} onEdit={() => setLim(true)} />
        <SettingRow label={L(locale, "تنبيهك بإيصال لم يُراجَع بعد (من مواعيد التواصل)", "Alert you about an unreviewed receipt after (contact hours)")} value={L(locale, `${transfer.reviewAlertMin} دقيقة`, `${transfer.reviewAlertMin} minutes`)} onEdit={() => setLim(true)} />
        <SettingRow label={L(locale, "أقصى عدد أماكن تنتظر التحويل أو المراجعة في الفترة الواحدة", "Most places per period awaiting a transfer or under review")} value={String(transfer.maxPendingPerPeriod)} onEdit={() => setLim(true)} />
        <SettingRow label={L(locale, "إيقاف التحويل لحساب بعد مهل منتهية بلا إيصال", "Stop transfers for an account after missed receipt windows")} value={transfer.strikeLimit ? L(locale, `بعد ${transfer.strikeLimit}`, `after ${transfer.strikeLimit}`) : L(locale, "لا يُوقف", "never")} onEdit={() => setLim(true)} />
        <p className="text-xs text-muted">{L(locale, "هذه الحدود للحجز الذي يقوم به المريض بنفسه. الحجوزات التي يسجلها الفريق لمرضى واتساب لا تتأثر بها. عند الوصول للحد يُخفى التحويل ويبقى الدفع الإلكتروني متاحًا.", "These limits apply to bookings patients make themselves. Bookings staff make for WhatsApp patients are unaffected. When a limit is reached, transfer is hidden and online payment stays available.")}</p>
        {manual.map((m) => <Toggle key={m.key} label={locale === "en" ? m.nameEn : m.nameAr} checked={m.enabled} disabled={pending} onChange={(v) => on(m, v)}
          hint={m.key === "international_transfer" ? L(locale, "للاستشارات الأونلاين فقط", "Online consultations only") : undefined} />)}
        {im && <button type="button" className="btn btn-secondary btn-sm border-crimson text-crimson" onClick={() => setIntl(true)}>{L(locale, "تعديل بيانات التحويل الدولي", "Edit international transfer details")}</button>}
      </section>
      <section className="card space-y-2 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{L(locale, "الدفع الإلكتروني (Paymob)", "Online payment (Paymob)")}</h2>
        <p className="text-sm text-muted">{L(locale, "الطريقة تظهر للمرضى فقط إذا كانت مفعّلة هنا ومُعدّة في حساب Paymob.", "A method shows to patients only when on here and set up in Paymob.")}</p>
        <GatewayReady s={status} />
        {gateway.map((m) => <Toggle key={m.key} label={locale === "en" ? m.nameEn : m.nameAr} checked={m.enabled} disabled={pending} onChange={(v) => on(m, v)}
          hint={!m.configured ? L(locale, "غير مُعدّة بعد في Paymob", "Not set up in Paymob yet") : !m.instant ? L(locale, "غير فورية", "Not instant") : undefined} />)}
      </section>
      {tr && <TransferSheet t={transfer} onClose={() => setTr(false)} />}
      {lim && <TransferLimitsSheet t={transfer} onClose={() => setLim(false)} />}
      {intl && im && <IntlSheet m={im} onClose={() => setIntl(false)} />}
    </div>
  );
}
function TransferSheet({ t, onClose }: { t: Transfer; onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty(t); const { save, pending, view } = useSave();
  return (
    <Sheet open title={L(locale, "حساب التحويل", "Transfer account")} onClose={onClose} dirty={dirty} footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => S.saveTransferAction(v), onClose)} />}>
      <label className="block"><span className="label">{L(locale, "رقم الموبايل للتحويل", "Mobile number for transfers")}</span><input className="input mt-1 text-lg" dir="ltr" inputMode="tel" value={v.number} onChange={(e) => setV({ ...v, number: e.target.value })} /></label>
      <label className="block"><span className="label">{L(locale, "اسم صاحب الحساب", "Account holder name")}</span><input className="input mt-1" value={v.accountName} onChange={(e) => setV({ ...v, accountName: e.target.value })} /></label>
      <label className="block"><span className="label">{L(locale, "رقم واتساب لاستلام صور التحويل", "WhatsApp for screenshots")}</span><input className="input mt-1 text-lg" dir="ltr" inputMode="tel" value={v.whatsapp} onChange={(e) => setV({ ...v, whatsapp: e.target.value })} /></label>
      <div className="grid grid-cols-2 gap-3">
        <TimeSelect label={L(locale, "التحويل متاح من", "Transfers from")} value={v.windowOpen} onChange={(x) => setV({ ...v, windowOpen: x })} />
        <TimeSelect label={L(locale, "إلى", "To")} value={v.windowClose === "23:59" ? "23:30" : v.windowClose} onChange={(x) => setV({ ...v, windowClose: x === "23:30" ? "23:59" : x })} />
      </div>
      {view}
    </Sheet>
  );
}
function TransferLimitsSheet({ t, onClose }: { t: Transfer; onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty(t); const { save, pending, view } = useSave();
  const num = (label: string, k: "receiptWindowMin" | "reviewAlertMin" | "reviewReleaseHours" | "maxPendingPerPeriod" | "strikeLimit", min: number, max: number, hint?: string) => (
    <label className="block"><span className="label">{label}</span>
      <input type="number" inputMode="numeric" min={min} max={max} className="input mt-1 text-xl font-bold" value={v[k]} onChange={(e) => setV({ ...v, [k]: Math.max(min, Math.min(max, Number(e.target.value) || 0)) })} />
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}</label>
  );
  return (
    <Sheet open title={L(locale, "حدود التحويل اليدوي", "Manual transfer limits")} onClose={onClose} dirty={dirty} footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => S.saveTransferAction(v), onClose)} />}>
      {num(L(locale, "مهلة رفع الإيصال ورقم العملية (دقيقة)", "Time to upload the receipt and reference (minutes)"), "receiptWindowMin", 5, 240, L(locale, "يظهر للمريض قبل بيانات التحويل. بعد رفع الإيصال يبقى المكان محجوزًا حتى تؤكد أو ترفض.", "Shown to the patient before the transfer details. Once the receipt is uploaded the place is kept until you confirm or reject."))}
      {num(L(locale, "تنبيه المالك بإيصال لم يُراجَع بعد (دقيقة من مواعيد التواصل)", "Alert the Owner about an unreviewed receipt after (minutes of contact hours)"), "reviewAlertMin", 10, 2000)}
      {num(L(locale, "تحرير مكان الإيصال الذي لم يُراجَع بعد (ساعة)", "Release the place of an unreviewed receipt after (hours)"), "reviewReleaseHours", 0, 240, L(locale, "0 = لا يتحرر أبدًا. يصلك تنبيه عند التحرير، ويمكن تأكيد المال بعده إن وصل.", "0 = never. You are alerted when it happens, and the money can still be confirmed afterwards."))}
      {num(L(locale, "أقصى عدد أماكن تنتظر التحويل أو المراجعة في الفترة", "Most places per period awaiting a transfer or under review"), "maxPendingPerPeriod", 0, 50, L(locale, "0 = لا يُعرض التحويل للمرضى أبدًا.", "0 = transfer is never offered to patients."))}
      {num(L(locale, "إيقاف التحويل لحساب بعد عدد مهل منتهية بلا إيصال", "Stop transfers for an account after this many missed receipt windows"), "strikeLimit", 0, 20, L(locale, "0 = لا يُوقف أبدًا. يمكن لمن لديه صلاحية تعديل المرضى إعادة السماح من ملف المريض.", "0 = never. Anyone who can edit patients can allow it again from the patient file."))}
      {view}
    </Sheet>
  );
}
function IntlSheet({ m, onClose }: { m: Method; onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty({ ar: m.instructionsAr ?? "", en: m.instructionsEn ?? "" }); const { save, pending, view } = useSave();
  return (
    <Sheet open title={L(locale, "بيانات التحويل البنكي الدولي", "International transfer details")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => S.saveMethodAction(m.key, { enabled: m.enabled, instructionsAr: v.ar || null, instructionsEn: v.en || null }), onClose)} />}>
      <label className="block"><span className="label">بالعربية</span><textarea className="input mt-1" value={v.ar} onChange={(e) => setV({ ...v, ar: e.target.value })} /></label>
      <label className="block"><span className="label">English</span><textarea dir="ltr" className="input mt-1" value={v.en} onChange={(e) => setV({ ...v, en: e.target.value })} /></label>
      {view}
    </Sheet>
  );
}

/* ---------------- Booking rules, written as sentences ---------------- */
function Policies({ policy }: { policy: Policy }) {
  const locale = useLocale();
  const [edit, setEdit] = useState<keyof Policy | null>(null);
  const rows: { k: keyof Policy; label: string; value: string; unit: [string, string]; min?: number; max?: number }[] = [
    { k: "bookingWindowDays", label: L(locale, "المريض يقدر يحجز قبل الموعد بحد أقصى", "Patients can book up to"), value: L(locale, `${policy.bookingWindowDays} يوم`, `${policy.bookingWindowDays} days ahead`), unit: ["يوم", "days"], min: 1, max: 120 },
    { k: "closeBeforeMin", label: L(locale, "يتوقف الحجز الأونلاين قبل بداية الفترة بـ", "Online booking closes before the period"), value: L(locale, `${policy.closeBeforeMin} دقيقة`, `${policy.closeBeforeMin} minutes`), unit: ["دقيقة", "minutes"], max: 1440 },
    { k: "holdOnlineMin", label: L(locale, "مدة صلاحية رابط الدفع أونلاين (المكان لا يُحجز إلا بعد الدفع)", "Online payment link validity (the place is booked only after payment)"), value: L(locale, `${policy.holdOnlineMin} دقيقة`, `${policy.holdOnlineMin} minutes`), unit: ["دقيقة", "minutes"], min: 5, max: 120 },
    { k: "holdTransferMin", label: L(locale, "مدة انتظار تحويل حجوزات الفريق لمرضى واتساب (داخل مواعيد التواصل)", "Waiting for a transfer on staff bookings for WhatsApp patients (within contact hours)"), value: L(locale, `${policy.holdTransferMin} دقيقة`, `${policy.holdTransferMin} minutes`), unit: ["دقيقة", "minutes"], min: 15, max: 1440 },
    { k: "urgentReleaseHours", label: L(locale, "الكشف المستعجل متاح حتى قبل الموعد بـ (بعدها يتحول لعادي)", "Urgent places sold until (then they become regular)"), value: L(locale, `${policy.urgentReleaseHours} ساعة`, `${policy.urgentReleaseHours} hours before`), unit: ["ساعة", "hours"], max: 168 },
    { k: "maxUnpaidHolds", label: L(locale, "عدد الحجوزات غير المدفوعة المسموح بها للمريض في نفس الوقت", "Unpaid bookings allowed per patient at once"), value: String(policy.maxUnpaidHolds), unit: ["", ""], min: 1, max: 5 },
  ];
  const row = rows.find((r) => r.k === edit);
  const { save, pending, view } = useSave();
  return (
    <section className="card p-4 sm:p-5">
      <h2 className="text-lg font-bold">{L(locale, "قواعد الحجز", "Booking rules")}</h2>
      <p className="mb-2 text-sm text-muted">{L(locale, "هذه القواعد تظهر للمرضى في صفحة سياسة الحجز تلقائيًا.", "These rules appear on the booking policy page automatically.")}</p>
      {view}
      {rows.map((r) => <SettingRow key={r.k} label={r.label} value={r.value} onEdit={() => setEdit(r.k)} />)}

      {row && <PolicySheet row={row} policy={policy} onClose={() => setEdit(null)} />}
    </section>
  );
}
function PolicySheet({ row, policy, onClose }: { row: { k: keyof Policy; label: string; unit: [string, string]; min?: number; max?: number }; policy: Policy; onClose: () => void }) {
  const locale = useLocale();
  const { v, setV, dirty } = useDirty(policy[row.k] as number);
  const { save, pending, view } = useSave();
  const big = (row.max ?? 0) > 60;
  return (
    <Sheet open title={row.label} onClose={onClose} dirty={dirty} footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => S.savePolicyAction({ ...policy, [row.k]: v }), onClose)} />}>
      {big ? (
        <label className="block"><span className="label">{row.unit[locale === "en" ? 1 : 0]}</span>
          <input type="number" inputMode="numeric" min={row.min ?? 0} max={row.max} className="input mt-1 text-2xl font-bold" value={v} onChange={(e) => setV(Math.max(row.min ?? 0, Math.min(row.max ?? 1e6, Number(e.target.value) || 0)))} /></label>
      ) : <Stepper label={row.unit[locale === "en" ? 1 : 0] || L(locale, "العدد", "Number")} value={v} onChange={setV} min={row.min ?? 0} max={row.max} />}
      {view}
    </Sheet>
  );
}

/* ---------------- Contact & identity ---------------- */
function ContactTab({ contact, identity, canContact, canContent }: { contact: Contact; identity: Identity; canContact: boolean; canContent: boolean }) {
  const locale = useLocale();
  const [edit, setEdit] = useState<"numbers" | "hours" | "helpline" | "emergency" | "names" | "social" | null>(null);
  return (
    <section className="card p-4 sm:p-5">
      <h2 className="text-lg font-bold">{L(locale, "التواصل", "Contact")}</h2>
      {canContact && <>
        <SettingRow label={L(locale, "أرقام الحجز (واتساب)", "Booking numbers (WhatsApp)")} value={<span dir="ltr" className="block">{contact.numbers.join(" · ")}</span>} onEdit={() => setEdit("numbers")} />
        <SettingRow label={L(locale, "رقم الطوارئ (اتصال وواتساب — لا يُحجز من الموقع)", "Emergency number (call & WhatsApp — not booked online)")} value={<span dir="ltr">{contact.emergency}</span>} onEdit={() => setEdit("emergency")} />
        <SettingRow label={L(locale, "مواعيد التواصل اليومية", "Daily contact hours")} value={`${fmt12(contact.open, locale)} – ${fmt12(contact.close, locale)}`} onEdit={() => setEdit("hours")} />
        <SettingRow label={L(locale, "خط دعم الصحة النفسية (يظهر في تنبيه الطوارئ)", "Mental-health helpline")} value={contact.helpline || <span className="text-muted">{L(locale, "غير محدد", "Not set")}</span>} onEdit={() => setEdit("helpline")} />
      </>}
      {canContent && <>
        <SettingRow label={L(locale, "اسم الدكتور والعيادة", "Doctor and clinic names")} value={identity.doctorAr} onEdit={() => setEdit("names")} />
        <SettingRow label={L(locale, "حسابات التواصل الاجتماعي", "Social accounts")} value={[identity.facebook, identity.instagram, identity.youtube, identity.tiktok].filter(Boolean).length + L(locale, " حسابات", " accounts")} onEdit={() => setEdit("social")} />
      </>}
      {edit === "numbers" && <NumbersSheet c={contact} onClose={() => setEdit(null)} />}
      {edit === "hours" && <HoursSheet c={contact} onClose={() => setEdit(null)} />}
      {edit === "helpline" && <TextSheet title={L(locale, "خط دعم الصحة النفسية", "Mental-health helpline")} value={contact.helpline} ltr onClose={() => setEdit(null)} onSave={(x) => S.saveContactAction({ ...contact, helpline: x })} />}
      {edit === "emergency" && <TextSheet title={L(locale, "رقم الطوارئ", "Emergency number")} value={contact.emergency} ltr onClose={() => setEdit(null)} onSave={(x) => S.saveContactAction({ ...contact, emergency: x })} />}
      {edit === "names" && <IdentitySheet id={identity} fields={["doctorAr", "doctorEn", "nameAr", "nameEn"]} onClose={() => setEdit(null)} />}
      {edit === "social" && <IdentitySheet id={identity} fields={["facebook", "facebook2", "instagram", "youtube", "tiktok"]} onClose={() => setEdit(null)} />}
    </section>
  );
}
function NumbersSheet({ c, onClose }: { c: Contact; onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty(c.numbers); const { save, pending, view } = useSave();
  return (
    <Sheet open title={L(locale, "أرقام الحجز", "Booking numbers")} onClose={onClose} dirty={dirty} footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => S.saveContactAction({ ...c, numbers: v.map((x) => x.trim()).filter(Boolean) }), onClose)} />}>
      {v.map((n, i) => (
        <div key={i} className="flex gap-2">
          <input className="input text-lg" dir="ltr" inputMode="tel" placeholder="01xxxxxxxxx" value={n} onChange={(e) => setV(v.map((x, j) => (j === i ? e.target.value : x)))} />
          <button type="button" className="btn btn-ghost text-err" onClick={() => setV(v.filter((_, j) => j !== i))} aria-label={L(locale, "حذف", "Remove")}>✕</button>
        </div>
      ))}
      {v.length < 8 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setV([...v, ""])}>+ {L(locale, "إضافة رقم", "Add number")}</button>}
      {view}
    </Sheet>
  );
}
function HoursSheet({ c, onClose }: { c: Contact; onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty({ open: c.open, close: c.close }); const { save, pending, view } = useSave();
  return (
    <Sheet open title={L(locale, "مواعيد التواصل", "Contact hours")} onClose={onClose} dirty={dirty} footer={<SaveBar pending={pending} disabled={v.close <= v.open} onCancel={onClose} onSave={() => save(() => S.saveContactAction({ ...c, ...v }), onClose)} />}>
      <div className="grid grid-cols-2 gap-3">
        <TimeSelect label={L(locale, "من", "From")} value={v.open} onChange={(x) => setV({ ...v, open: x })} />
        <TimeSelect label={L(locale, "إلى", "To")} value={v.close} onChange={(x) => setV({ ...v, close: x })} />
      </div>
      <p className="text-xs text-muted">{L(locale, "مهلة انتظار التحويل تُحسب داخل هذه المواعيد فقط.", "The transfer waiting time only counts inside these hours.")}</p>
      {view}
    </Sheet>
  );
}
function TextSheet({ title, value, ltr, onClose, onSave }: { title: string; value: string; ltr?: boolean; onClose: () => void; onSave: (v: string) => Promise<{ ok: true; data?: unknown } | { ok: false; error: string }> }) {
  const { v, setV, dirty } = useDirty(value); const { save, pending, view } = useSave();
  return (
    <Sheet open title={title} onClose={onClose} dirty={dirty} footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => onSave(v), onClose)} />}>
      <input className="input text-lg" dir={ltr ? "ltr" : undefined} value={v} onChange={(e) => setV(e.target.value)} />
      {view}
    </Sheet>
  );
}
function IdentitySheet({ id, fields, onClose }: { id: Identity; fields: (keyof Identity)[]; onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty(id); const { save, pending, view } = useSave();
  const labels: Record<keyof Identity, string> = { doctorAr: "اسم الدكتور بالعربية", doctorEn: "Doctor's name in English", nameAr: "اسم العيادات بالعربية", nameEn: "Clinics name in English", facebook: "Facebook", facebook2: "Facebook (2)", instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok" };
  return (
    <Sheet open title={fields.includes("facebook") ? L(locale, "حسابات التواصل الاجتماعي", "Social accounts") : L(locale, "الأسماء", "Names")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => S.saveIdentityAction(v), onClose)} />}>
      {fields.map((k) => (
        <label key={k} className="block"><span className="label">{labels[k]}</span>
          <input className="input mt-1" dir={k.endsWith("Ar") ? undefined : "ltr"} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
      ))}
      {view}
    </Sheet>
  );
}
