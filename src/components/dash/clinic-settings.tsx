"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { Sheet, SaveBar, Stepper, TimeSelect, Toggle, Tabs, SettingRow, useSave, useDirty, fmt12 } from "./ui";
import * as S from "@/app/actions/staff";
import type { Policy, Contact, Transfer, Identity, OnlinePricing, OnlineRules, Tiers } from "@/server/services/settings";
import { L, money } from "@/lib/l";

type Branch = { id: string; slug: string; nameAr: string; nameEn: string; addressAr: string; addressEn: string; landmarksAr: string; landmarksEn: string; mapUrl: string | null; isOnline: boolean; active: boolean; sort: number };
type Price = { branchId: string; visitType: string; price: number; offered: boolean };
type Method = { key: string; nameAr: string; nameEn: string; enabled: boolean; instant: boolean; channel: string; instructionsAr: string | null; instructionsEn: string | null; configured: boolean };

export function ClinicSettings(p: {
  branches: Branch[]; prices: Price[]; methods: Method[]; policy: Policy; contact: Contact; transfer: Transfer; identity: Identity; onlinePricing: OnlinePricing; onlineRules: OnlineRules;
  can: { branches: boolean; prices: boolean; methods: boolean; policies: boolean; contact: boolean; content: boolean };
}) {
  const locale = useLocale();
  const tabs = [
    p.can.prices && { key: "prices", label: L(locale, "الأسعار", "Prices") },
    p.can.branches && { key: "branches", label: L(locale, "الفروع", "Branches") },
    p.can.methods && { key: "methods", label: L(locale, "طرق الدفع", "Payment") },
    p.can.policies && { key: "policies", label: L(locale, "قواعد الحجز", "Booking rules") },
    (p.can.contact || p.can.content) && { key: "contact", label: L(locale, "التواصل", "Contact") },
  ].filter(Boolean) as { key: string; label: string }[];
  const [tab, setTab] = useState(tabs[0]?.key ?? "");
  return (
    <div className="space-y-4">
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      {tab === "prices" && <Prices branches={p.branches} prices={p.prices} online={p.onlinePricing} rules={p.onlineRules} />}
      {tab === "branches" && <Branches branches={p.branches} />}
      {tab === "methods" && <Methods methods={p.methods} transfer={p.transfer} />}
      {tab === "policies" && <Policies policy={p.policy} />}
      {tab === "contact" && <ContactTab contact={p.contact} identity={p.identity} canContact={p.can.contact} canContent={p.can.content} />}
    </div>
  );
}

/* ---------------- Prices ---------------- */
function Prices({ branches, prices, online, rules }: { branches: Branch[]; prices: Price[]; online: OnlinePricing; rules: OnlineRules }) {
  const [rulesOpen, setRulesOpen] = useState(false);
  const [tierEdit, setTierEdit] = useState<keyof OnlinePricing | null>(null);
  const locale = useLocale();
  const [edit, setEdit] = useState<{ b: Branch; vt: string } | null>(null);
  const get = (b: string, vt: string) => prices.find((x) => x.branchId === b && x.visitType === vt);
  return (
    <section className="card p-4 sm:p-5">
      <h2 className="text-lg font-bold">{L(locale, "أسعار الكشف", "Visit prices")}</h2>
      <p className="mb-2 text-sm text-muted">{L(locale, "السعر الجديد يُطبق على الحجوزات الجديدة فقط. الحجوزات القديمة تبقى بسعرها.", "A new price applies to new bookings only.")}</p>
      {branches.filter((b) => b.active && b.isOnline).map((b) => (
        <div key={b.id} className="mt-3 rounded-2xl bg-paper px-4">
          <p className="pt-3 font-bold">{locale === "en" ? b.nameEn : b.nameAr}</p>
          <p className="text-xs text-muted">{L(locale, "السعر يتحدد تلقائيًا حسب مكان إقامة المريض وجنسيته.", "The price is set automatically from where the patient lives and their nationality.")}</p>
          {([["egypt", "مقيم داخل مصر (أي جنسية)", "Living in Egypt (any nationality)"], ["egyptianAbroad", "مصري مقيم خارج مصر", "Egyptian living abroad"], ["foreignAbroad", "غير مصري مقيم خارج مصر", "Non-Egyptian living abroad"],
            ["urgentEgypt", "مستعجل — داخل مصر", "Urgent — in Egypt"], ["urgentEgyptianAbroad", "مستعجل — مصري بالخارج", "Urgent — Egyptian abroad"], ["urgentForeignAbroad", "مستعجل — غير مصري بالخارج", "Urgent — non-Egyptian abroad"]] as [keyof OnlinePricing, string, string][])
            .map(([k, ar, en]) => <SettingRow key={k} label={L(locale, ar, en)} value={money(online[k], locale)} onEdit={() => setTierEdit(k)} />)}
          {(() => { const u = get(b.id, "urgent"); return <SettingRow label={L(locale, "الاستشارة المستعجلة متاحة", "Urgent online consultations")} value={u?.offered ? L(locale, "نعم", "Yes") : L(locale, "لا", "No")} onEdit={() => setEdit({ b, vt: "urgent" })} />; })()}
          {(() => { const e = get(b.id, "emergency"); return <SettingRow label={L(locale, "طوارئ (بالهاتف وتسجلها موظفة الحجز)", "Emergency (by phone, recorded by staff)")} value={e?.offered === false ? <span className="text-muted">{L(locale, "غير متاح", "Not offered")}</span> : money(e?.price ?? 0, locale)} onEdit={() => setEdit({ b, vt: "emergency" })} />; })()}
          <SettingRow label={L(locale, "قواعد الاستشارة الأونلاين", "Online consultation rules")} value={<span className="text-sm font-normal">{rulesSummary(rules, locale)}</span>} onEdit={() => setRulesOpen(true)} />
        </div>
      ))}
      {rulesOpen && <RulesSheet rules={rules} onClose={() => setRulesOpen(false)} />}
      {tierEdit && <TierSheet online={online} k={tierEdit} onClose={() => setTierEdit(null)} />}
      {branches.filter((b) => b.active && !b.isOnline).map((b) => (
        <div key={b.id} className="mt-3 rounded-2xl bg-paper px-4">
          <p className="pt-3 font-bold">{locale === "en" ? b.nameEn : b.nameAr}</p>
          {(b.isOnline ? ["regular"] : ["regular", "urgent", "emergency"]).map((vt) => {
            const x = get(b.id, vt);
            return <SettingRow key={vt} label={vt === "emergency" ? L(locale, "طوارئ (بالهاتف وتسجلها موظفة الحجز)", "Emergency (by phone, recorded by staff)") : vt === "urgent" ? L(locale, "كشف مستعجل", "Urgent visit") : b.isOnline ? L(locale, "الاستشارة", "Consultation") : L(locale, "كشف عادي", "Regular visit")}
              value={x?.offered === false ? <span className="text-muted">{L(locale, "غير متاح", "Not offered")}</span> : money(x?.price ?? 0, locale)} onEdit={() => setEdit({ b, vt })} />;
          })}
        </div>
      ))}
      {edit && <PriceSheet b={edit.b} vt={edit.vt} cur={get(edit.b.id, edit.vt)} onClose={() => setEdit(null)} />}
    </section>
  );
}
const TIERS: [keyof Tiers, string, string][] = [["egypt", "مقيم داخل مصر", "Living in Egypt"], ["egyptianAbroad", "مصري مقيم خارج مصر", "Egyptian abroad"], ["foreignAbroad", "غير مصري مقيم خارج مصر", "Non-Egyptian abroad"]];
function rulesSummary(r: OnlineRules, locale: string) {
  const rel = r.urgentReleaseHours > 0 ? L(locale, `المكان المستعجل يفتح كعادي قبل الموعد بـ ${r.urgentReleaseHours} ساعة`, `Urgent place opens as regular ${r.urgentReleaseHours}h before`) : L(locale, "المكان المستعجل لا يفتح كعادي أبدًا", "Urgent place never opens as regular");
  return rel;
}
function RulesSheet({ rules, onClose }: { rules: OnlineRules; onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty(rules); const { save, pending, view } = useSave();
  const release = v.urgentReleaseHours > 0;
  return (
    <Sheet open title={L(locale, "قواعد الاستشارة الأونلاين", "Online consultation rules")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => S.saveOnlineRulesAction(v), onClose)} />}>
      <p className="text-sm text-muted">{L(locale, "عدد الأماكن العادية والمستعجلة في كل يوم يتحدد من صفحة «المواعيد». المريض يحجز المكان العادي بالسعر العادي؛ وإذا امتلأ يحجز المكان المستعجل بالسعر المستعجل.", "The number of regular and urgent places per day is set on the Schedule page. Patients take the regular place at the regular price; when it is full they take the urgent place at the urgent price.")}</p>
      <p className="mt-2 font-semibold">{L(locale, "من يحق له المكان العادي؟", "Who can take the regular place?")}</p>
      {TIERS.map(([k, ar, en]) => <Toggle key={k} label={L(locale, ar, en)} checked={v.regularTiers[k]} onChange={(o) => setV({ ...v, regularTiers: { ...v.regularTiers, [k]: o } })} />)}
      <p className="text-xs text-muted">{L(locale, "من لا يحق له المكان العادي يُعرض عليه المكان المستعجل مباشرة.", "Anyone not allowed the regular place is offered the urgent place directly.")}</p>
      <p className="mt-2 font-semibold">{L(locale, "من يحق له المكان المستعجل؟", "Who can take the urgent place?")}</p>
      {TIERS.map(([k, ar, en]) => <Toggle key={k} label={L(locale, ar, en)} checked={v.urgentTiers[k]} onChange={(o) => setV({ ...v, urgentTiers: { ...v.urgentTiers, [k]: o } })} />)}
      <p className="mt-2 font-semibold">{L(locale, "لو لم يُحجز المكان المستعجل", "If the urgent place is not booked")}</p>
      <Toggle label={L(locale, "افتحه كمكان عادي قبل الموعد بفترة", "Open it as a regular place some time before")} checked={release} onChange={(o) => setV({ ...v, urgentReleaseHours: o ? 48 : 0 })} />
      {release && <Stepper label={L(locale, "قبل الموعد بكم ساعة", "Hours before")} value={v.urgentReleaseHours} onChange={(x) => setV({ ...v, urgentReleaseHours: x })} min={1} max={720} />}
      {view}
    </Sheet>
  );
}

function TierSheet({ online, k, onClose }: { online: OnlinePricing; k: keyof OnlinePricing; onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty(online[k]); const { save, pending, view } = useSave();
  return (
    <Sheet open title={L(locale, "سعر الاستشارة الأونلاين", "Online consultation price")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => S.saveOnlinePricingAction({ ...online, [k]: v }), onClose)} />}>
      <label className="block"><span className="label">{L(locale, "السعر بالجنيه", "Price in EGP")}</span>
        <input type="number" inputMode="numeric" min={0} step={100} className="input mt-1 text-2xl font-bold" value={v} onChange={(e) => setV(Math.max(0, Number(e.target.value) || 0))} /></label>
      {view}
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
      {vt === "emergency" && <Toggle label={L(locale, "تسجيل الطوارئ متاح في هذا الفرع", "Emergencies can be recorded here")} hint={L(locale, "الطوارئ لا تظهر للمرضى في الموقع. يتواصل المريض بالهاتف أو الواتساب، وتسجلها موظفة الحجز من «حجز جديد».", "Emergencies never show on the site. The patient calls or messages, and booking staff record it from New booking.")} checked={v.offered} onChange={(o) => setV({ ...v, offered: o })} />}
      {vt === "urgent" && <Toggle label={L(locale, "الكشف المستعجل متاح في هذا الفرع", "Urgent visits offered here")} checked={v.offered} onChange={(o) => setV({ ...v, offered: o })} />}
      {view}
    </Sheet>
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
  const F = (k: keyof typeof v, label: string, ltr = false) => (
    <label className="block"><span className="label">{label}</span><input className="input mt-1" dir={ltr ? "ltr" : undefined} value={String(v[k])} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
  );
  return (
    <Sheet open title={b ? L(locale, "تعديل الفرع", "Edit branch") : L(locale, "فرع جديد", "New branch")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} onCancel={onClose} onSave={() => save(() => S.saveBranchAction(b?.id ?? null, { ...v, slug: v.slug || `branch-${Date.now().toString(36)}`, mapUrl: v.mapUrl || null }), onClose)} />}>
      {F("nameAr", "اسم الفرع بالعربية")}{F("nameEn", "Branch name in English", true)}
      {F("addressAr", "العنوان بالعربية")}{F("addressEn", "Address in English", true)}
      {F("landmarksAr", "علامة مميزة بجوار العيادة")}{F("landmarksEn", "Landmark in English", true)}
      {F("mapUrl", L(locale, "رابط خرائط جوجل", "Google Maps link"), true)}
      <Toggle label={L(locale, "الفرع مفعّل ويظهر للمرضى", "Branch is active and shown to patients")} checked={v.active} onChange={(x) => setV({ ...v, active: x })} />
      {view}
    </Sheet>
  );
}

/* ---------------- Payment methods (switches save immediately) ---------------- */
function Methods({ methods, transfer }: { methods: Method[]; transfer: Transfer }) {
  const locale = useLocale();
  const { save, pending, view } = useSave();
  const [tr, setTr] = useState(false);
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
        {manual.map((m) => <Toggle key={m.key} label={locale === "en" ? m.nameEn : m.nameAr} checked={m.enabled} disabled={pending} onChange={(v) => on(m, v)}
          hint={m.key === "international_transfer" ? L(locale, "للاستشارات الأونلاين فقط", "Online consultations only") : undefined} />)}
        {im && <button type="button" className="btn btn-ghost btn-sm text-crimson" onClick={() => setIntl(true)}>{L(locale, "تعديل بيانات التحويل الدولي", "Edit international transfer details")}</button>}
      </section>
      <section className="card space-y-2 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{L(locale, "الدفع الإلكتروني (Paymob)", "Online payment (Paymob)")}</h2>
        <p className="text-sm text-muted">{L(locale, "الطريقة تظهر للمرضى فقط إذا كانت مفعّلة هنا ومُعدّة في حساب Paymob.", "A method shows to patients only when on here and set up in Paymob.")}</p>
        {gateway.map((m) => <Toggle key={m.key} label={locale === "en" ? m.nameEn : m.nameAr} checked={m.enabled} disabled={pending} onChange={(v) => on(m, v)}
          hint={!m.configured ? L(locale, "غير مُعدّة بعد في Paymob", "Not set up in Paymob yet") : !m.instant ? L(locale, "غير فورية", "Not instant") : undefined} />)}
      </section>
      {tr && <TransferSheet t={transfer} onClose={() => setTr(false)} />}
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
    { k: "holdTransferMin", label: L(locale, "مدة انتظار التحويل (داخل مواعيد التواصل)", "Waiting for a transfer (within contact hours)"), value: L(locale, `${policy.holdTransferMin} دقيقة`, `${policy.holdTransferMin} minutes`), unit: ["دقيقة", "minutes"], min: 15, max: 1440 },
    { k: "rescheduleCutoffHours", label: L(locale, "المريض يقدر يغيّر موعده حتى قبل الموعد بـ", "Patients can change their time until"), value: L(locale, `${policy.rescheduleCutoffHours} ساعة`, `${policy.rescheduleCutoffHours} hours before`), unit: ["ساعة", "hours"], max: 168 },
    { k: "maxReschedules", label: L(locale, "أقصى عدد مرات لتغيير الموعد", "Maximum changes per booking"), value: L(locale, `${policy.maxReschedules} مرة`, `${policy.maxReschedules} times`), unit: ["مرة", "times"], max: 10 },
    { k: "cancelCutoffHours", label: L(locale, "المريض يقدر يلغي حتى قبل الموعد بـ", "Patients can cancel until"), value: L(locale, `${policy.cancelCutoffHours} ساعة`, `${policy.cancelCutoffHours} hours before`), unit: ["ساعة", "hours"], max: 336 },
    { k: "urgentReleaseHours", label: L(locale, "الكشف المستعجل متاح حتى قبل الموعد بـ (بعدها يتحول لعادي)", "Urgent places sold until (then they become regular)"), value: L(locale, `${policy.urgentReleaseHours} ساعة`, `${policy.urgentReleaseHours} hours before`), unit: ["ساعة", "hours"], max: 168 },
    { k: "refundPercent", label: L(locale, "نسبة الاسترداد عند الإلغاء في الوقت المسموح", "Refund when cancelled in time"), value: `${policy.refundPercent}%`, unit: ["%", "%"], max: 100 },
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
      <div className="pt-3"><Toggle label={L(locale, "استرداد الفرق عند النقل لموعد أرخص", "Refund the difference when moving to a cheaper slot")} checked={policy.refundDifference} disabled={pending}
        onChange={(x) => save(() => S.savePolicyAction({ ...policy, refundDifference: x }))} /></div>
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
