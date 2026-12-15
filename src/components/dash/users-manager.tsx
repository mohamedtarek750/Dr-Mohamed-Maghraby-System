"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { UserRound, ShieldCheck } from "lucide-react";
import { Sheet, SaveBar, Toggle, Tabs, useSave, useDirty } from "./ui";
import * as S from "@/app/actions/staff";
import { L, cn } from "@/lib/l";

type Perm = { area: string; key: string; ar: string; en: string };
type Role = { id: string; nameAr: string; nameEn: string; isOwner: boolean; isSystem: boolean; perms: string[]; /** has exactly what this other role has, always */ follows?: { nameAr: string; nameEn: string } | null };
type U = { id: string; name: string; email: string; roleId: string | null; active: boolean; totp: boolean; mustChange: boolean; overrides: { permission: string; granted: boolean }[] };

export function UsersManager({ users, roles, assignable, perms, areas, canUsers, canRoles, meOwner = false, meId = "", canSalary = false }: { users: U[]; roles: Role[]; assignable: string[]; perms: Perm[]; areas: Record<string, [string, string]>; canUsers: boolean; canRoles: boolean; meOwner?: boolean; meId?: string; canSalary?: boolean }) {
  const locale = useLocale();
  const tabs = [{ key: "staff", label: L(locale, "الموظفون", "Staff") }, ...(canRoles ? [{ key: "roles", label: L(locale, "صلاحيات كل وظيفة", "Role permissions") }] : [])];
  const [tab, setTab] = useState("staff");
  const [open, setOpen] = useState<U | "new" | null>(null);
  const mayGive = roles.filter((r) => assignable.includes(r.id));
  const roleName = (id: string | null) => { const r = roles.find((x) => x.id === id); return r ? (locale === "en" ? r.nameEn : r.nameAr) : "—"; };
  return (
    <div className="space-y-4">
      {tabs.length > 1 && <Tabs tabs={tabs} active={tab} onChange={setTab} />}
      {tab === "staff" && (
        <section className="space-y-2">
          {canUsers && mayGive.length > 0 && <button type="button" className="btn btn-primary w-full sm:w-auto" onClick={() => setOpen("new")}>+ {L(locale, "إضافة موظف جديد", "Add a staff member")}</button>}
          {users.map((u) => (
            <button key={u.id} type="button" disabled={!canUsers} onClick={() => setOpen(u)} className="card flex w-full items-center gap-3 p-4 text-start hover:border-crimson disabled:hover:border-line">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-blush text-crimson"><UserRound size={20} /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{u.name || u.email}</span>
                <span className="block truncate text-sm text-muted" dir="ltr">{u.email}</span>
              </span>
              <span className="text-end text-sm">
                <span className="block font-semibold">{roleName(u.roleId)}</span>
                <span className={cn("chip mt-1", u.active ? "bg-ok-soft text-ok" : "bg-line text-ink-soft")}>{u.active ? L(locale, "نشط", "Active") : L(locale, "موقوف", "Inactive")}</span>
              </span>
            </button>
          ))}
        </section>
      )}
      {tab === "roles" && canRoles && <RolePerms roles={roles} perms={perms} areas={areas} />}
      {open === "new" && <InviteSheet roles={mayGive} canSalary={canSalary} onClose={() => setOpen(null)} />}
      {open && open !== "new" && <UserSheet u={open} roles={roles} mayGive={mayGive} perms={perms} areas={areas} canRoles={canRoles} canRemove={meOwner && open.id !== meId} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Only the jobs the signed-in person may hand out. A job they may not hand out is shown (not selectable) when it is the person's current one. */
function RolePicker({ roles, value, onChange, fixed }: { roles: Role[]; value: string; onChange: (v: string) => void; fixed?: Role }) {
  const locale = useLocale();
  const picked = roles.find((r) => r.id === value);
  return (
    <fieldset className="space-y-2">
      <legend className="label mb-1">{L(locale, "الوظيفة", "Role")}</legend>
      {fixed && (
        <p className="rounded-2xl border border-line bg-paper p-3 text-sm"><b>{locale === "en" ? fixed.nameEn : fixed.nameAr}</b><span className="block text-muted">{L(locale, "تغيير هذه الوظيفة من حساب المالك فقط.", "Only the owner can change this role.")}</span></p>
      )}
      {!fixed && roles.map((r) => (
        <label key={r.id} className={cn("flex cursor-pointer items-center gap-3 rounded-2xl border p-3", value === r.id ? "border-crimson bg-blush" : "border-line")}>
          <input type="radio" className="h-5 w-5 accent-[#a32035]" checked={value === r.id} onChange={() => onChange(r.id)} />
          <span><span className="font-semibold">{locale === "en" ? r.nameEn : r.nameAr}</span>
            {r.follows && <span className="block text-xs text-muted">{L(locale, `للمسؤول عن صيانة النظام. صلاحياته هي صلاحيات «${r.follows.nameAr}» فقط، ولا يُعطى أكثر منها.`, `For the person who maintains the system. Has exactly what "${r.follows.nameEn}" has, never more.`)}</span>}</span>
        </label>
      ))}
      {!fixed && picked?.isOwner && <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">{L(locale, "تنبيه: هذه الوظيفة تفتح لصاحبها كل شيء: الملفات الطبية، والتقارير المالية، وإدارة الموظفين. لا تمنحها إلا للدكتور أو لمن يقوم مقامه.", "Careful: this role opens everything: medical files, finance and staff management. Give it only to the doctor or someone acting for him.")}</p>}
    </fieldset>
  );
}
/** One more question before the owner role is handed out. */
function sureAboutOwner(locale: string, roles: Role[], roleId: string, was?: string | null) {
  const r = roles.find((x) => x.id === roleId);
  if (!r?.isOwner || roleId === was) return true;
  return confirm(L(locale, "ستمنح هذا الشخص وظيفة المالك بكل الصلاحيات. هل أنت متأكد؟", "You are about to give this person the owner role with every permission. Are you sure?"));
}

function InviteSheet({ roles, canSalary, onClose }: { roles: Role[]; canSalary: boolean; onClose: () => void }) {
  const locale = useLocale();
  const { v, setV, dirty } = useDirty({ name: "", email: "", roleId: roles.length === 1 ? roles[0].id : "", salary: "" });
  const { save, pending, view } = useSave();
  const [link, setLink] = useState<string | null>(null);
  if (link !== null) return (
    <Sheet open title={L(locale, "تم إرسال الدعوة", "Invitation sent")} onClose={onClose} footer={<button className="btn btn-primary w-full" onClick={onClose}>{L(locale, "تم", "Done")}</button>}>
      <p>{L(locale, "أرسلنا للموظف رسالة على بريده فيها رابط لاختيار كلمة المرور (صالح 7 أيام).", "We emailed the staff member a link to choose a password (valid 7 days).")}</p>
      {link && <p className="break-all rounded-xl bg-warn-soft p-3 text-xs text-warn" dir="ltr">{link}</p>}
    </Sheet>
  );
  return (
    <Sheet open title={L(locale, "موظف جديد", "New staff member")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} disabled={!v.name || !v.email || !v.roleId} saveLabel={L(locale, "إرسال الدعوة", "Send invitation")} onCancel={onClose} onSave={() => sureAboutOwner(locale, roles, v.roleId) && save(() => S.inviteStaffAction({ name: v.name, email: v.email, roleId: v.roleId, salary: canSalary && v.salary ? Number(v.salary) : null }), (d) => setLink((d as { link: string | null }).link ?? ""), L(locale, "تم إرسال الدعوة", "Invitation sent"))} />}>
      <label className="block"><span className="label">{L(locale, "الاسم", "Name")}</span><input className="input mt-1" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
      <label className="block"><span className="label">{L(locale, "البريد الإلكتروني", "Email")}</span><input type="email" className="input mt-1" dir="ltr" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></label>
      <RolePicker roles={roles} value={v.roleId} onChange={(x) => setV({ ...v, roleId: x })} />
      {canSalary && (
        <label className="block"><span className="label">{L(locale, "المرتب الشهري (اختياري)", "Monthly salary (optional)")}</span>
          <input type="number" inputMode="numeric" min={0} className="input mt-1" dir="ltr" value={v.salary} onChange={(e) => setV({ ...v, salary: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">{L(locale, "إن كتبته أُضيف إلى المرتبات في صفحة «المصاريف» من هذا الشهر، ويمكن تعديله هناك.", "If filled, it is added to salaries on the Expenses page from this month; you can change it there.")}</span>
        </label>
      )}
      {view}
    </Sheet>
  );
}

function UserSheet({ u, roles, mayGive, perms, areas, canRoles, canRemove, onClose }: { u: U; roles: Role[]; mayGive: Role[]; perms: Perm[]; areas: Record<string, [string, string]>; canRoles: boolean; canRemove: boolean; onClose: () => void }) {
  const locale = useLocale();
  const { v, setV, dirty } = useDirty({ name: u.name, email: u.email, roleId: u.roleId ?? "" });
  const { save, pending, view } = useSave();
  const act = useSave();
  const [temp, setTemp] = useState<string | null>(null);
  const [permsOpen, setPermsOpen] = useState(false);
  if (permsOpen) return <OverridesSheet u={u} role={roles.find((r) => r.id === u.roleId)} perms={perms} areas={areas} onClose={() => setPermsOpen(false)} />;
  return (
    <Sheet open title={u.name || u.email} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} disabled={!dirty} onCancel={onClose} onSave={() => sureAboutOwner(locale, roles, v.roleId, u.roleId) && save(() => S.updateStaffAction(u.id, v), onClose)} />}>
      <label className="block"><span className="label">{L(locale, "الاسم", "Name")}</span><input className="input mt-1" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
      <label className="block"><span className="label">{L(locale, "البريد الإلكتروني (يُستخدم لتسجيل الدخول)", "Email (used to sign in)")}</span><input type="email" className="input mt-1" dir="ltr" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></label>
      <RolePicker roles={mayGive} value={v.roleId} onChange={(x) => setV({ ...v, roleId: x })} fixed={mayGive.some((r) => r.id === u.roleId) ? undefined : roles.find((r) => r.id === u.roleId)} />
      {view}
      <div className="space-y-2 border-t border-line pt-4">
        <p className="label">{L(locale, "إجراءات أخرى", "Other actions")}</p>
        {act.view}
        {temp && <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">{L(locale, "كلمة المرور المؤقتة (أعطها للموظف، وسيُطلب منه تغييرها عند الدخول):", "Temporary password (give it to the staff member; they must change it):")} <b dir="ltr" className="font-mono">{temp}</b></p>}
        {canRoles && <button type="button" className="btn btn-secondary w-full" onClick={() => setPermsOpen(true)}><ShieldCheck size={16} />{L(locale, "صلاحيات خاصة لهذا الموظف", "Permissions for this person")}{u.overrides.length > 0 && ` (${u.overrides.length})`}</button>}
        <button type="button" className="btn btn-secondary w-full" disabled={act.pending} onClick={() => confirm(L(locale, "إنشاء كلمة مرور مؤقتة جديدة لهذا الموظف؟", "Create a new temporary password?")) && act.save(() => S.resetStaffPasswordAction(u.id), (d) => setTemp((d as { temp: string }).temp), L(locale, "تم إنشاء كلمة مرور مؤقتة", "Temporary password created"))}>{L(locale, "نسي كلمة المرور؟ أنشئ كلمة مؤقتة", "Forgot password? Create a temporary one")}</button>
        {u.totp && <button type="button" className="btn btn-secondary w-full" disabled={act.pending} onClick={() => act.save(() => S.resetStaff2faAction(u.id))}>{L(locale, "إعادة ضبط التحقق بخطوتين", "Reset two-step verification")}</button>}
        <button type="button" className={cn("btn w-full", u.active ? "btn-ghost text-err" : "btn-secondary")} disabled={act.pending}
          onClick={() => (!u.active || confirm(L(locale, "إيقاف هذا الموظف؟ لن يستطيع الدخول للوحة التحكم.", "Deactivate? They will not be able to sign in."))) && act.save(() => S.updateStaffAction(u.id, { active: !u.active }), onClose)}>
          {u.active ? L(locale, "إيقاف الموظف", "Deactivate") : L(locale, "إعادة تفعيل الموظف", "Reactivate")}
        </button>
        {canRemove && !u.active && (
          <button type="button" className="btn btn-ghost w-full text-err" disabled={act.pending}
            onClick={() => confirm(L(locale, "حذف هذا الموظف من القائمة نهائيًا؟ لن يستطيع الدخول، وتبقى أعماله السابقة مسجَّلة باسمه في سجل العمليات.", "Delete this staff member from the list for good? They cannot sign in, and their past actions stay in the activity log under their name.")) && act.save(() => S.removeStaffAction(u.id), onClose)}>
            {L(locale, "حذف الموظف من القائمة", "Delete from the staff list")}
          </button>
        )}
        {canRemove && u.active && <p className="text-center text-xs text-muted">{L(locale, "للحذف من القائمة: أوقف الموظف أولًا.", "To delete from the list: deactivate first.")}</p>}
      </div>
    </Sheet>
  );
}

/** Switches show what this person can do; changing one makes it an individual exception to the role. */
function OverridesSheet({ u, role, perms, areas, onClose }: { u: U; role?: Role; perms: Perm[]; areas: Record<string, [string, string]>; onClose: () => void }) {
  const locale = useLocale();
  const { save, pending, view } = useSave();
  const [ov, setOv] = useState(u.overrides);
  const fromRole = (k: string) => !!role && (role.isOwner || role.perms.includes(k));
  const effective = (k: string) => { const o = ov.find((x) => x.permission === k); return o ? o.granted : fromRole(k); };
  const change = (k: string, on: boolean) => {
    const mode = on === fromRole(k) ? "inherit" : on ? "grant" : "revoke";
    setOv(mode === "inherit" ? ov.filter((x) => x.permission !== k) : [...ov.filter((x) => x.permission !== k), { permission: k, granted: on }]);
    save(() => S.setOverrideAction(u.id, k, mode));
  };
  return (
    <Sheet open title={`${L(locale, "صلاحيات", "Permissions")}: ${u.name || u.email}`} onClose={onClose}
      footer={<button type="button" className="btn btn-primary w-full" onClick={onClose}>{L(locale, "تم", "Done")}</button>}>
      <p className="text-sm text-muted">{role?.isOwner ? L(locale, "هذا الموظف مالك ولديه كل الصلاحيات دائمًا.", "This person is an Owner and always has every permission.")
        : role?.follows ? L(locale, `صلاحيات هذه الوظيفة هي صلاحيات «${role.follows.nameAr}» دائمًا. يمكنك هنا إيقاف صلاحية عن هذا الشخص، ولا يمكن إعطاؤه صلاحية زائدة.`, `This role always has what "${role.follows.nameEn}" has. You can switch a permission off for this person, never add one.`)
        : L(locale, "المفعّل باللون الأخضر مسموح. أي تغيير هنا يخص هذا الموظف فقط ولا يغيّر باقي من لهم نفس الوظيفة. كل تغيير يُحفظ فورًا.", "Green means allowed. Changes here apply to this person only and save immediately.")}</p>
      {view}
      {!role?.isOwner && Object.keys(areas).map((area) => (
        <div key={area} className="space-y-2">
          <p className="font-bold">{areas[area][locale === "en" ? 1 : 0]}</p>
          {perms.filter((p) => p.area === area).map((p) => (
            <Toggle key={p.key} label={locale === "en" ? p.en : p.ar} checked={effective(p.key)} disabled={pending || (!!role?.follows && !fromRole(p.key))}
              hint={ov.some((x) => x.permission === p.key) ? L(locale, "مختلف عن الوظيفة — خاص بهذا الموظف", "Differs from the role — this person only") : undefined}
              onChange={(on) => change(p.key, on)} />
          ))}
        </div>
      ))}
    </Sheet>
  );
}

function RolePerms({ roles, perms, areas }: { roles: Role[]; perms: Perm[]; areas: Record<string, [string, string]> }) {
  const locale = useLocale();
  const editable = roles.filter((r) => !r.isOwner && !r.follows);
  const following = roles.filter((r) => r.follows);
  const [rid, setRid] = useState(editable[0]?.id ?? "");
  const role = roles.find((r) => r.id === rid);
  const [state, setState] = useState<Record<string, string[]>>(Object.fromEntries(roles.map((r) => [r.id, r.perms])));
  const { save, pending, view } = useSave();
  const [newOpen, setNewOpen] = useState(false);
  const del = useSave();
  return (
    <section className="space-y-3">
      <p className="text-sm text-muted">{L(locale, "اختر الوظيفة، ثم فعّل أو أوقف ما تستطيع فعله. كل تغيير يُحفظ فورًا ويطبق على كل الموظفين في هذه الوظيفة. المالك (الدكتور) لديه كل الصلاحيات دائمًا.", "Pick a role, then switch what it can do. Changes save immediately for everyone with that role. The Owner always has everything.")}</p>
      <div className="flex flex-wrap gap-2">
        {editable.map((r) => <button key={r.id} type="button" onClick={() => setRid(r.id)} className={cn("btn btn-sm", rid === r.id ? "btn-primary" : "btn-secondary")}>{locale === "en" ? r.nameEn : r.nameAr}</button>)}
        <button type="button" className="btn btn-secondary btn-sm border-crimson text-crimson" onClick={() => setNewOpen(true)}>+ {L(locale, "وظيفة جديدة", "New role")}</button>
      </div>
      {following.map((r) => <p key={r.id} className="text-sm text-muted">{L(locale, `«${r.nameAr}»: صلاحياتها هي صلاحيات «${r.follows!.nameAr}» دائمًا، فلا تُعدَّل من هنا.`, `"${r.nameEn}": always has what "${r.follows!.nameEn}" has, so it is not edited here.`)}</p>)}
      {view}{del.view}
      {role && (
        <div className="card space-y-4 p-4">
          {Object.keys(areas).map((area) => (
            <div key={area} className="space-y-2">
              <p className="font-bold">{areas[area][locale === "en" ? 1 : 0]}</p>
              {perms.filter((p) => p.area === area).map((p) => (
                <Toggle key={p.key} label={locale === "en" ? p.en : p.ar} checked={(state[role.id] ?? []).includes(p.key)} disabled={pending}
                  onChange={(on) => { setState({ ...state, [role.id]: on ? [...(state[role.id] ?? []), p.key] : (state[role.id] ?? []).filter((x) => x !== p.key) }); save(() => S.setRolePermAction(role.id, p.key, on)); }} />
              ))}
            </div>
          ))}
          {!role.isSystem && <button type="button" className="btn btn-ghost w-full text-err" onClick={() => confirm(L(locale, "حذف هذه الوظيفة؟", "Delete this role?")) && del.save(() => S.deleteRoleAction(role.id))}>{L(locale, "حذف الوظيفة", "Delete role")}</button>}
        </div>
      )}
      {newOpen && <NewRoleSheet onClose={() => setNewOpen(false)} />}
    </section>
  );
}
function NewRoleSheet({ onClose }: { onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty({ ar: "", en: "" }); const { save, pending, view } = useSave();
  return (
    <Sheet open title={L(locale, "وظيفة جديدة", "New role")} onClose={onClose} dirty={dirty} footer={<SaveBar pending={pending} disabled={!v.ar} onCancel={onClose} onSave={() => save(() => S.createRoleAction(v.ar, v.en || v.ar), onClose)} />}>
      <label className="block"><span className="label">الاسم بالعربية</span><input className="input mt-1" placeholder="مثلًا: محاسب" value={v.ar} onChange={(e) => setV({ ...v, ar: e.target.value })} /></label>
      <label className="block"><span className="label">Name in English</span><input className="input mt-1" dir="ltr" value={v.en} onChange={(e) => setV({ ...v, en: e.target.value })} /></label>
      <p className="text-xs text-muted">{L(locale, "بعد الحفظ اختر الوظيفة الجديدة وفعّل صلاحياتها.", "After saving, pick the new role and switch on its permissions.")}</p>
      {view}
    </Sheet>
  );
}
