import { setRequestLocale } from "next-intl/server";
import { desc, eq, ilike } from "drizzle-orm";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { fmtDateTime } from "@/server/lib/time";
import { L } from "@/lib/l";

export default async function Audit({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale, "audit.view");
  const { q } = await searchParams;
  const rows = await db.select({ a: schema.auditLog, who: schema.users.name, email: schema.users.email }).from(schema.auditLog)
    .leftJoin(schema.users, eq(schema.users.id, schema.auditLog.actorId))
    .where(q ? ilike(schema.auditLog.action, `%${q.slice(0, 60)}%`) : undefined)
    .orderBy(desc(schema.auditLog.id)).limit(300);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "سجل العمليات", "Audit log")}</h1>
      <form className="flex gap-2"><input name="q" defaultValue={q} dir="ltr" className="input" placeholder="booking. / auth. / document.opened" /><button className="btn btn-secondary">{L(locale, "بحث", "Search")}</button></form>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>{L(locale, "الوقت", "When")}</th><th>{L(locale, "من", "Who")}</th><th>{L(locale, "العملية", "Action")}</th><th>{L(locale, "السجل", "Record")}</th></tr></thead>
          <tbody>{rows.map(({ a, who, email }) => (
            <tr key={a.id}><td className="whitespace-nowrap">{fmtDateTime(a.createdAt, locale)}</td><td>{who || email || "—"}</td><td dir="ltr" className="font-mono text-xs">{a.action}</td><td dir="ltr" className="font-mono text-xs">{a.entity} {a.entityId?.slice(0, 8)}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
