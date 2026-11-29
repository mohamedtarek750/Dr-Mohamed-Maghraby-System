import { setRequestLocale } from "next-intl/server";
import { and, asc, eq, gte } from "drizzle-orm";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { getClinic } from "@/server/services/clinic";
import { db, schema } from "@/server/db";
import { sessionsWithCounts, ensureSessions } from "@/server/services/schedule";
import { addDays, cairoDate, fmtShortDate, fmtTime12 } from "@/server/lib/time";
import { Section, ActionButton } from "@/components/dash/kit";
import { TemplateRow, AddTemplate, ExceptionForms, CapacityOverride } from "@/components/dash/settings-forms";
import { removeExceptionAction } from "@/app/actions/staff";
import { L } from "@/lib/l";

export default async function Schedule({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ branch?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, ["schedule.manage", "schedule.manage_exceptions"]);
  const sp = await searchParams;
  const c = await getClinic();
  const allBranches = await db.select().from(schema.branches).orderBy(asc(schema.branches.sort));
  const branch = allBranches.find((b) => b.id === sp.branch) ?? allBranches[0];
  const templates = await db.select().from(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.branchId, branch.id)).orderBy(asc(schema.scheduleTemplates.weekday), asc(schema.scheduleTemplates.startTime));
  const exceptions = await db.select().from(schema.scheduleExceptions).where(and(eq(schema.scheduleExceptions.branchId, branch.id), gte(schema.scheduleExceptions.date, cairoDate()))).orderBy(asc(schema.scheduleExceptions.date));
  const today = cairoDate();
  await ensureSessions(today, addDays(today, 14), [branch.id]);
  const upcoming = await sessionsWithCounts({ from: today, to: addDays(today, 14), branchId: branch.id });
  const occ = v.perms.has("bookings.view_occupancy");
  void c;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "المواعيد", "Schedule")}</h1>
      <div className="flex flex-wrap gap-1">{allBranches.map((b) => <Link key={b.id} href={`/dashboard/schedule?branch=${b.id}`} className={`btn btn-sm ${b.id === branch.id ? "btn-primary" : "btn-secondary"}`}>{locale === "en" ? b.nameEn : b.nameAr}</Link>)}</div>
      {v.perms.has("schedule.manage") && (
        <Section title={L(locale, "الفترات الأسبوعية والسعة", "Weekly periods and capacity")}>
          <div className="space-y-2">{templates.map((t) => <TemplateRow key={t.id} t={t} />)}</div>
          <div className="mt-4 border-t border-line pt-4"><AddTemplate branchId={branch.id} /></div>
        </Section>
      )}
      {v.perms.has("schedule.manage_exceptions") && (
        <Section title={L(locale, "الاستثناءات", "Exceptions")}>
          <ExceptionForms branchId={branch.id} />
          <ul className="mt-4 space-y-1 text-sm">
            {exceptions.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-paper p-2">
                <span>{fmtShortDate(e.date, locale)} · {e.kind === "closed" ? L(locale, "مغلق", "Closed") : e.kind === "extra" ? `${L(locale, "فترة إضافية", "Extra period")} ${e.startTime}–${e.endTime}` : `${L(locale, "سعة خاصة", "Capacity override")} ${e.startTime} (${e.capacityRegular}/${e.capacityUrgent})`}{e.reason && ` · ${e.reason}`}</span>
                <ActionButton action={removeExceptionAction.bind(null, e.id)}>{L(locale, "إزالة", "Remove")}</ActionButton>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {v.perms.has("schedule.manage") && (
        <Section title={L(locale, "سعة يوم محدد (الأسبوعين القادمين)", "Single-date capacity (next two weeks)")}>
          <ul className="divide-y divide-line text-sm">
            {upcoming.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{fmtShortDate(s.date, locale)} · {branch.isOnline ? L(locale, "مرن", "flexible") : fmtTime12(s.startTime, locale)} {occ && <span className="text-muted">({s.takenRegular}/{s.capacityRegular} · {s.takenUrgent}/{s.capacityUrgent})</span>}</span>
                <CapacityOverride sessionId={s.id} r={s.capacityRegular} u={s.capacityUrgent} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
