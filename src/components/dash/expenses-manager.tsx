"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { Pencil, Trash2 } from "lucide-react";
import { Sheet, SaveBar, Tabs, useSave, useDirty } from "./ui";
import * as S from "@/app/actions/staff";
import { L, money } from "@/lib/l";

type Emp = { id: string; name: string; title: string; monthlySalary: number; startMonth: string; endMonth: string | null };
type Rec = { id: string; name: string; category: string; monthlyAmount: number; startMonth: string; endMonth: string | null };
type Exp = { id: string; date: string; category: string; amount: number; note: string | null };

const thisMonth = () => new Date().toISOString().slice(0, 7);
const today = () => new Date().toISOString().slice(0, 10);
const monthLabel = (m: string, locale: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(m + "-15T00:00:00Z"));
const REC_CAT: Record<string, [string, string]> = { rent: ["إيجار", "Rent"], installment: ["قسط", "Installment"], other: ["مصروف شهري آخر", "Other monthly"] };
const EXP_CAT: Record<string, [string, string]> = { supplies: ["مستلزمات", "Supplies"], bills: ["فواتير (كهرباء/مياه/إنترنت)", "Bills"], maintenance: ["صيانة", "Maintenance"], marketing: ["إعلانات وتسويق", "Marketing"], other: ["أخرى", "Other"] };

export function ExpensesManager({ emps, rec, one }: { emps: Emp[]; rec: Rec[]; one: Exp[] }) {
  const locale = useLocale();
  const [tab, setTab] = useState("emps");
  const [edit, setEdit] = useState<{ kind: "emp" | "rec" | "exp"; item: Emp | Rec | Exp | null } | null>(null);
  const del = useSave();
  const m = thisMonth();
  const active = (x: { startMonth: string; endMonth: string | null }) => x.startMonth <= m && (!x.endMonth || x.endMonth >= m);
  const Row = ({ title, sub, amount, onEdit, onDelete }: { title: string; sub: string; amount: string; onEdit: () => void; onDelete: () => void }) => (
    <li className="flex items-center justify-between gap-2 rounded-2xl bg-paper p-3">
      <div className="min-w-0"><p className="font-bold">{title}</p><p className="text-sm text-muted">{sub}</p></div>
      <div className="flex shrink-0 items-center gap-1">
        <b className="me-2">{amount}</b>
        <button type="button" className="btn btn-secondary btn-sm px-2" onClick={onEdit} aria-label={L(locale, "تعديل", "Edit")}><Pencil size={15} /></button>
        <button type="button" className="btn btn-ghost btn-sm px-2 text-err" onClick={onDelete} aria-label={L(locale, "حذف", "Delete")}><Trash2 size={15} /></button>
      </div>
    </li>
  );
  const period = (x: { startMonth: string; endMonth: string | null }) => `${L(locale, "من", "From")} ${monthLabel(x.startMonth, locale)}${x.endMonth ? ` ${L(locale, "حتى", "to")} ${monthLabel(x.endMonth, locale)}` : ` — ${L(locale, "مستمر", "ongoing")}`}`;
  return (
    <div className="space-y-4">
      <Tabs active={tab} onChange={setTab} tabs={[{ key: "emps", label: L(locale, "الموظفون والمرتبات", "Staff & salaries") }, { key: "rec", label: L(locale, "إيجار وأقساط", "Rent & installments") }, { key: "one", label: L(locale, "مصاريف أخرى", "Other expenses") }]} />
      {del.view}
      {tab === "emps" && (
        <section className="card space-y-3 p-4">
          <div className="flex items-center justify-between"><p className="text-sm text-muted">{L(locale, `مرتبات هذا الشهر: ${money(emps.filter(active).reduce((s, e) => s + e.monthlySalary, 0), locale)}`, `This month's salaries: ${money(emps.filter(active).reduce((s, e) => s + e.monthlySalary, 0), locale)}`)}</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdit({ kind: "emp", item: null })}>+ {L(locale, "موظف", "Employee")}</button></div>
          <ul className="space-y-2">{emps.map((e) => <Row key={e.id} title={`${e.name}${e.title ? ` — ${e.title}` : ""}`} sub={period(e)} amount={money(e.monthlySalary, locale)} onEdit={() => setEdit({ kind: "emp", item: e })} onDelete={() => confirm(L(locale, "حذف الموظف وكل مرتباته من الحسابات؟ إن ترك العمل فالأفضل تحديد «آخر شهر» بدل الحذف.", "Delete this employee and all their salaries? If they left, set the last month instead.")) && del.save(() => S.deleteEmployeeAction(e.id))} />)}</ul>
          {!emps.length && <p className="text-muted">{L(locale, "لم تتم إضافة موظفين بعد.", "No employees yet.")}</p>}
        </section>
      )}
      {tab === "rec" && (
        <section className="card space-y-3 p-4">
          <div className="flex items-center justify-between"><p className="text-sm text-muted">{L(locale, "مبالغ تتكرر كل شهر: إيجار العيادات والأقساط.", "Amounts paid every month.")}</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdit({ kind: "rec", item: null })}>+ {L(locale, "إضافة", "Add")}</button></div>
          <ul className="space-y-2">{rec.map((r) => <Row key={r.id} title={`${r.name} · ${REC_CAT[r.category]?.[locale === "en" ? 1 : 0]}`} sub={period(r)} amount={money(r.monthlyAmount, locale)} onEdit={() => setEdit({ kind: "rec", item: r })} onDelete={() => confirm(L(locale, "حذف هذا المصروف من كل الشهور؟", "Delete from all months?")) && del.save(() => S.deleteRecurringAction(r.id))} />)}</ul>
          {!rec.length && <p className="text-muted">{L(locale, "لا يوجد.", "None.")}</p>}
        </section>
      )}
      {tab === "one" && (
        <section className="card space-y-3 p-4">
          <div className="flex items-center justify-between"><p className="text-sm text-muted">{L(locale, "مصاريف لمرة واحدة: مستلزمات، فواتير، صيانة…", "One-off expenses.")}</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdit({ kind: "exp", item: null })}>+ {L(locale, "مصروف", "Expense")}</button></div>
          <ul className="space-y-2">{one.map((x) => <Row key={x.id} title={EXP_CAT[x.category]?.[locale === "en" ? 1 : 0] ?? x.category} sub={`${x.date}${x.note ? ` · ${x.note}` : ""}`} amount={money(x.amount, locale)} onEdit={() => setEdit({ kind: "exp", item: x })} onDelete={() => confirm(L(locale, "حذف هذا المصروف؟", "Delete this expense?")) && del.save(() => S.deleteExpenseAction(x.id))} />)}</ul>
          {!one.length && <p className="text-muted">{L(locale, "لا يوجد.", "None.")}</p>}
        </section>
      )}
      {edit?.kind === "emp" && <EmpSheet e={edit.item as Emp | null} onClose={() => setEdit(null)} />}
      {edit?.kind === "rec" && <RecSheet r={edit.item as Rec | null} onClose={() => setEdit(null)} />}
      {edit?.kind === "exp" && <ExpSheet x={edit.item as Exp | null} onClose={() => setEdit(null)} />}
    </div>
  );
}

function Money({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return <label className="block"><span className="label">{label}</span><input type="number" inputMode="numeric" min={0} className="input mt-1 text-2xl font-bold" value={value || ""} placeholder="0" onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} /></label>;
}
function MonthField({ value, onChange, label, optional }: { value: string | null; onChange: (v: string | null) => void; label: string; optional?: boolean }) {
  const locale = useLocale();
  return (
    <label className="block"><span className="label">{label}</span>
      <input type="month" className="input mt-1" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} />
      {optional && <span className="mt-1 block text-xs text-muted">{L(locale, "اتركه فارغًا إذا كان مستمرًا.", "Leave empty if ongoing.")}</span>}
    </label>
  );
}

function EmpSheet({ e, onClose }: { e: Emp | null; onClose: () => void }) {
  const locale = useLocale();
  const { v, setV, dirty } = useDirty({ name: e?.name ?? "", title: e?.title ?? "", monthlySalary: e?.monthlySalary ?? 0, startMonth: e?.startMonth ?? thisMonth(), endMonth: e?.endMonth ?? null });
  const { save, pending, view } = useSave();
  return (
    <Sheet open title={e ? L(locale, "تعديل موظف", "Edit employee") : L(locale, "موظف جديد", "New employee")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} disabled={!v.name || !v.startMonth} onCancel={onClose} onSave={() => save(() => S.saveEmployeeAction(e?.id ?? null, v), onClose)} />}>
      <label className="block"><span className="label">{L(locale, "الاسم", "Name")}</span><input className="input mt-1" value={v.name} onChange={(x) => setV({ ...v, name: x.target.value })} /></label>
      <label className="block"><span className="label">{L(locale, "الوظيفة", "Job")}</span><input className="input mt-1" placeholder={L(locale, "مثلًا: سكرتيرة، تمريض", "e.g. receptionist")} value={v.title} onChange={(x) => setV({ ...v, title: x.target.value })} /></label>
      <Money label={L(locale, "المرتب الشهري (جنيه)", "Monthly salary (EGP)")} value={v.monthlySalary} onChange={(x) => setV({ ...v, monthlySalary: x })} />
      <MonthField label={L(locale, "بدأ العمل من شهر", "Started in")} value={v.startMonth} onChange={(x) => setV({ ...v, startMonth: x ?? thisMonth() })} />
      <MonthField label={L(locale, "آخر شهر (إذا ترك العمل)", "Last month (if they left)")} value={v.endMonth} onChange={(x) => setV({ ...v, endMonth: x })} optional />
      {view}
    </Sheet>
  );
}
function RecSheet({ r, onClose }: { r: Rec | null; onClose: () => void }) {
  const locale = useLocale();
  const { v, setV, dirty } = useDirty({ name: r?.name ?? "", category: r?.category ?? "rent", monthlyAmount: r?.monthlyAmount ?? 0, startMonth: r?.startMonth ?? thisMonth(), endMonth: r?.endMonth ?? null });
  const { save, pending, view } = useSave();
  return (
    <Sheet open title={r ? L(locale, "تعديل", "Edit") : L(locale, "مصروف شهري جديد", "New monthly expense")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} disabled={!v.name} onCancel={onClose} onSave={() => save(() => S.saveRecurringAction(r?.id ?? null, v), onClose)} />}>
      <fieldset className="grid grid-cols-3 gap-2">{Object.entries(REC_CAT).map(([k, n]) => (
        <button key={k} type="button" onClick={() => setV({ ...v, category: k })} className={`btn btn-sm ${v.category === k ? "btn-primary" : "btn-secondary"}`}>{n[locale === "en" ? 1 : 0]}</button>
      ))}</fieldset>
      <label className="block"><span className="label">{L(locale, "الوصف", "Description")}</span><input className="input mt-1" placeholder={L(locale, "مثلًا: إيجار عيادة المهندسين", "e.g. Mohandessin clinic rent")} value={v.name} onChange={(x) => setV({ ...v, name: x.target.value })} /></label>
      <Money label={L(locale, "المبلغ كل شهر (جنيه)", "Amount per month (EGP)")} value={v.monthlyAmount} onChange={(x) => setV({ ...v, monthlyAmount: x })} />
      <MonthField label={L(locale, "يبدأ من شهر", "Starts in")} value={v.startMonth} onChange={(x) => setV({ ...v, startMonth: x ?? thisMonth() })} />
      <MonthField label={v.category === "installment" ? L(locale, "آخر قسط في شهر", "Last installment in") : L(locale, "ينتهي في شهر", "Ends in")} value={v.endMonth} onChange={(x) => setV({ ...v, endMonth: x })} optional />
      {view}
    </Sheet>
  );
}
function ExpSheet({ x, onClose }: { x: Exp | null; onClose: () => void }) {
  const locale = useLocale();
  const { v, setV, dirty } = useDirty({ date: x?.date ?? today(), category: x?.category ?? "supplies", amount: x?.amount ?? 0, note: x?.note ?? "" });
  const { save, pending, view } = useSave();
  return (
    <Sheet open title={x ? L(locale, "تعديل مصروف", "Edit expense") : L(locale, "مصروف جديد", "New expense")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} disabled={!v.amount} onCancel={onClose} onSave={() => save(() => S.saveExpenseAction(x?.id ?? null, { ...v, note: v.note || null }), onClose)} />}>
      <div className="grid grid-cols-2 gap-2">{Object.entries(EXP_CAT).map(([k, n]) => (
        <button key={k} type="button" onClick={() => setV({ ...v, category: k })} className={`btn btn-sm ${v.category === k ? "btn-primary" : "btn-secondary"}`}>{n[locale === "en" ? 1 : 0]}</button>
      ))}</div>
      <Money label={L(locale, "المبلغ (جنيه)", "Amount (EGP)")} value={v.amount} onChange={(a) => setV({ ...v, amount: a })} />
      <label className="block"><span className="label">{L(locale, "التاريخ", "Date")}</span><input type="date" className="input mt-1" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></label>
      <label className="block"><span className="label">{L(locale, "ملاحظة (اختياري)", "Note (optional)")}</span><input className="input mt-1" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></label>
      {view}
    </Sheet>
  );
}
