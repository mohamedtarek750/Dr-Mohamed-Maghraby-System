import { setRequestLocale } from "next-intl/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { PERMISSIONS, AREA_NAMES, FOLLOWS } from "@/server/lib/permissions";
import { UsersManager } from "@/components/dash/users-manager";
import { L } from "@/lib/l";

export default async function Users({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, ["users.view", "users.manage", "roles.manage"]);
  const roles = await db.select().from(schema.roles).orderBy(asc(schema.roles.createdAt));
  const rp = await db.select().from(schema.rolePermissions);
  const users = await db.select().from(schema.users).where(and(eq(schema.users.kind, "staff"), isNull(schema.users.removedAt))).orderBy(asc(schema.users.createdAt));
  const ov = await db.select().from(schema.userPermissionOverrides);
  const meOwner = !!roles.find((r) => r.id === v.user.roleId)?.isOwner;
  // non-owners only see (and can hand out) permissions they hold themselves
  const grantable = PERMISSIONS.filter(([, key]) => meOwner || v.perms.has(key));
  // the same rule the server enforces: only the owner hands out the owner role, and nobody hands out a role holding more than they do
  // a role that follows another (the developer follows the manager) has exactly that role's permissions
  const lead = (r: { id: string; key: string }) => roles.find((x) => x.key === FOLLOWS[r.key]);
  const permsOf = (roleId: string) => {
    const r = roles.find((x) => x.id === roleId);
    const from = r && FOLLOWS[r.key] ? lead(r)?.id : roleId;
    return rp.filter((x) => x.roleId === from).map((x) => x.permission);
  };
  const assignable = roles.filter((r) => meOwner || (!r.isOwner && permsOf(r.id).every((p) => (v.perms as Set<string>).has(p)))).map((r) => r.id);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "الموظفون والصلاحيات", "Staff and permissions")}</h1>
        <p className="text-sm text-muted">{L(locale, "اضغط على أي موظف لتعديل بياناته أو وظيفته.", "Tap a staff member to edit their details or role.")}</p>
      </div>
      <UsersManager assignable={assignable} meOwner={meOwner} meId={v.user.id} canSalary={v.perms.has("expenses.manage")} canUsers={v.perms.has("users.manage")} canRoles={v.perms.has("roles.manage")} areas={AREA_NAMES}
        perms={grantable.map(([area, key, ar, en]) => ({ area, key, ar, en }))}
        roles={roles.map((r) => ({ id: r.id, nameAr: r.nameAr, nameEn: r.nameEn, isOwner: r.isOwner, isSystem: r.isSystem, perms: permsOf(r.id), follows: FOLLOWS[r.key] ? { nameAr: lead(r)?.nameAr ?? "", nameEn: lead(r)?.nameEn ?? "" } : null }))}
        users={users.map((u) => ({ id: u.id, name: u.name, email: u.email, roleId: u.roleId, active: u.active, totp: u.totpEnabled, mustChange: u.mustChangePassword,
          overrides: ov.filter((o) => o.userId === u.id).map((o) => ({ permission: o.permission, granted: o.granted })) }))} />
    </div>
  );
}
