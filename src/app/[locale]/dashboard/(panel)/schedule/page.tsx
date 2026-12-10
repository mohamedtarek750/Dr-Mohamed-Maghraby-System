import { setRequestLocale } from "next-intl/server";
import { and, asc, eq, gte } from "drizzle-orm";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { cairoDate } from "@/server/lib/time";
import { ScheduleManager } from "@/components/dash/schedule-manager";
import { RestCyclePanel } from "@/components/dash/rest-cycle-panel";
import { getSetting } from "@/server/services/settings";
import { L } from "@/lib/l";

export default async function Schedule({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ branch?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, ["schedule.manage", "schedule.manage_exceptions", "bookings.set_meeting_link"]);
  const sp = await searchParams;
  const branches = await db.select().from(schema.branches).where(eq(schema.branches.active, true)).orderBy(asc(schema.branches.sort));
  const branch = branches.find((b) => b.id === sp.branch) ?? branches[0];
  const { currentTemplates, restCycleView } = await import("@/server/services/schedule-changes");
  const templates = await currentTemplates([branch.id]);
  const rest = await restCycleView();
  const exceptions = await db.select().from(schema.scheduleExceptions).where(and(eq(schema.scheduleExceptions.branchId, branch.id), gte(schema.scheduleExceptions.date, cairoDate()))).orderBy(asc(schema.scheduleExceptions.date));
  const [urgent] = await db.select().from(schema.branchPrices).where(and(eq(schema.branchPrices.branchId, branch.id), eq(schema.branchPrices.visitType, "urgent")));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "المواعيد", "Schedule")}</h1>
        <p className="text-sm text-muted">{L(locale, "اختر الفرع أولًا.", "Choose the branch first.")}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {branches.map((b) => (
          <Link key={b.id} href={`/dashboard/schedule?branch=${b.id}`} className={`btn ${b.id === branch.id ? "btn-primary" : "btn-secondary"}`}>{locale === "en" ? b.nameEn : b.nameAr}</Link>
        ))}
      </div>
      {(v.perms.has("schedule.manage") || v.perms.has("schedule.manage_exceptions")) && (
        <RestCyclePanel cycle={rest.cycle} upcoming={rest.upcoming} today={rest.today} canManage={v.perms.has("schedule.manage")} canExceptions={v.perms.has("schedule.manage_exceptions")} />
      )}
      <ScheduleManager key={branch.id} branchId={branch.id} isOnline={branch.isOnline} urgentOffered={!!urgent?.offered}
        templates={templates.map((t) => ({ id: t.id, weekday: t.weekday, startTime: t.startTime, endTime: t.endTime, capacityRegular: t.capacityRegular, capacityUrgent: t.capacityUrgent, active: t.active, validFrom: t.validFrom, validTo: t.validTo }))}
        exceptions={exceptions.map((e) => ({ id: e.id, date: e.date, kind: e.kind, startTime: e.startTime, endTime: e.endTime, capacityRegular: e.capacityRegular, capacityUrgent: e.capacityUrgent, reason: e.reason }))}
        canManage={v.perms.has("schedule.manage")} canExceptions={v.perms.has("schedule.manage_exceptions")} />
    </div>
  );
}
