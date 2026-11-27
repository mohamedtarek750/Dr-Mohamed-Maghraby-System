import { setRequestLocale } from "next-intl/server";
import { asc, eq } from "drizzle-orm";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { PERMISSIONS, AREA_NAMES } from "@/server/lib/permissions";
import { Section, ActionButton } from "@/components/dash/kit";
import { InviteForm, NewRole, PermissionSwitch, StaffUserRow, OverrideSelect } from "@/components/dash/settings-forms";
import { deleteRoleAction } from "@/app/actions/staff";
import { L } from "@/lib/l";

export default async function Users({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ user?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, ["users.view", "users.manage", "roles.manage"]);
  const sp = await searchParams;
  const roles = await db.select().from(schema.roles).orderBy(asc(schema.roles.createdAt));
  const rp = await db.select().from(schema.rolePermissions);
  const users = await db.select().from(schema.users).where(eq(schema.users.kind, "staff")).orderBy(asc(schema.users.createdAt));
  const roleOpts = roles.map((r) => ({ id: r.id, name: locale === "en" ? r.nameEn : r.nameAr }));
  const en = locale === "en";
  const areas = [...new Set(PERMISSIONS.map((p) => p[0]))];
  const focus = users.find((u) => u.id === sp.user);
  const overrides = focus ? await db.select().from(schema.userPermissionOverrides).where(eq(schema.userPermissionOverrides.userId, focus.id)) : [];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "المستخدمون والأدوار", "Users and roles")}</h1>
      <Section title={L(locale, "الموظفون", "Staff users")}>
        <div className="space-y-2">
          {users.map((u) => v.perms.has("users.manage")
            ? <div key={u.id}><StaffUserRow u={{ id: u.id, name: u.name, email: u.email, roleId: u.roleId, active: u.active, totp: u.totpEnabled, mustChange: u.mustChangePassword }} roles={roleOpts} />
                {v.perms.has("roles.manage") && <a href={`?user=${u.id}#overrides`} className="mt-1 inline-block text-xs text-crimson underline">{L(locale, "صلاحيات فردية لهذا المستخدم", "Individual permissions for this user")}</a>}</div>
            : <p key={u.id} className="rounded bg-paper p-2 text-sm">{u.name} · <span dir="ltr">{u.email}</span> · {roleOpts.find((r) => r.id === u.roleId)?.name}</p>)}
        </div>
        {v.perms.has("users.manage") && <div className="mt-4 border-t border-line pt-4"><p className="label mb-2">{L(locale, "دعوة موظف جديد", "Invite a new staff member")}</p><InviteForm roles={roleOpts} /></div>}
      </Section>

      {v.perms.has("roles.manage") && (
        <Section title={L(locale, "شبكة الصلاحيات", "Permissions grid")} actions={<NewRole />}>
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>{L(locale, "الصلاحية", "Permission")}</th>{roles.map((r) => <th key={r.id} className="text-center">{en ? r.nameEn : r.nameAr}{!r.isSystem && <div className="mt-1"><ActionButton variant="ghost" action={deleteRoleAction.bind(null, r.id)} confirmText={L(locale, "حذف الدور؟", "Delete role?")}>✕</ActionButton></div>}</th>)}</tr></thead>
              <tbody>
                {areas.map((area) => [
                  <tr key={area}><td colSpan={roles.length + 1} className="bg-paper font-bold">{AREA_NAMES[area][en ? 1 : 0]}</td></tr>,
                  ...PERMISSIONS.filter((p) => p[0] === area).map(([, key, ar, enDesc]) => (
                    <tr key={key}>
                      <td><span className="block">{en ? enDesc : ar}</span><code className="text-xs text-muted" dir="ltr">{key}</code></td>
                      {roles.map((r) => <td key={r.id} className="text-center"><PermissionSwitch roleId={r.id} perm={key} on={r.isOwner || rp.some((x) => x.roleId === r.id && x.permission === key)} disabled={r.isOwner} /></td>)}
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">{L(locale, "دور المالك لديه كل الصلاحيات دائمًا ولا يمكن حذفه.", "The Owner role always has every permission and cannot be deleted.")}</p>
        </Section>
      )}

      {focus && v.perms.has("roles.manage") && (
        <section id="overrides"><Section title={`${L(locale, "صلاحيات فردية:", "Individual permissions:")} ${focus.name || focus.email}`}>
          <div className="grid gap-2 sm:grid-cols-2">
            {PERMISSIONS.map(([, key, ar, enDesc]) => {
              const o = overrides.find((x) => x.permission === key);
              return <label key={key} className="flex items-center justify-between gap-2 rounded bg-paper p-2 text-sm"><span>{en ? enDesc : ar}</span><OverrideSelect userId={focus.id} perm={key} value={o ? (o.granted ? "grant" : "revoke") : "inherit"} /></label>;
            })}
          </div>
        </Section></section>
      )}
    </div>
  );
}
