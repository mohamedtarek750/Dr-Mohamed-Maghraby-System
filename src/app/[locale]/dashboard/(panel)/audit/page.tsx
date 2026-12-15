import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { activity, activityPeople, GROUPS } from "@/server/services/activity";
import { fmtDateTime } from "@/server/lib/time";
import { AutoForm } from "@/components/dash/auto-form";
import { L } from "@/lib/l";

type Search = { who?: string; group?: string; from?: string; to?: string; views?: string; before?: string };

/** One place for everything anyone did: who (name and e-mail), when, what, and what changed. */
export default async function Audit({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Search> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale, "audit.view");
  const sp = await searchParams;
  const f = { who: sp.who || undefined, group: sp.group && GROUPS[sp.group] ? sp.group : undefined, from: sp.from || undefined, to: sp.to || undefined, views: sp.views === "1", before: sp.before && /^\d+$/.test(sp.before) ? Number(sp.before) : undefined };
  const [{ rows, more }, people] = await Promise.all([activity(f, locale), activityPeople()]);
  const i = locale === "en" ? 1 : 0;
  const q = (extra: Record<string, string>) => new URLSearchParams({ ...Object.fromEntries(Object.entries({ who: f.who, group: f.group, from: f.from, to: f.to, views: f.views ? "1" : undefined }).filter(([, v]) => v) as [string, string][]), ...extra }).toString();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "سجل العمليات", "Activity log")}</h1>
        <p className="text-sm text-muted">{L(locale, "كل إجراء تم في النظام: من نفّذه (الاسم والبريد)، ومتى، وما الذي تغيّر. السجل يُكتب تلقائيًا لحظة الإجراء ولا يمكن تعديله أو حذف شيء منه.", "Every action in the system: who did it (name and e-mail), when, and what changed. Entries are written automatically at the moment of the action and cannot be edited or deleted.")}</p>
      </div>
      <AutoForm className="card grid grid-cols-2 gap-2 p-3 lg:grid-cols-5">
        <label className="block text-sm">{L(locale, "من نفّذ", "Who")}
          <select name="who" defaultValue={f.who ?? ""} className="input mt-1">
            <option value="">{L(locale, "كل فريق العيادة", "The whole clinic team")}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name || p.email}{p.removed ? L(locale, " (محذوف)", " (deleted)") : ""}</option>)}
            <option value="system">{L(locale, "النظام (تلقائي)", "The system (automatic)")}</option>
            <option value="patients">{L(locale, "المرضى (من حساباتهم)", "Patients (from their accounts)")}</option>
          </select>
        </label>
        <label className="block text-sm">{L(locale, "نوع الإجراء", "Kind of action")}
          <select name="group" defaultValue={f.group ?? ""} className="input mt-1">
            <option value="">{L(locale, "كل الأنواع", "All kinds")}</option>
            {Object.entries(GROUPS).map(([k, g]) => <option key={k} value={k}>{g.name[i]}</option>)}
          </select>
        </label>
        <label className="block text-sm">{L(locale, "من يوم", "From")}<input type="date" name="from" defaultValue={f.from} className="input mt-1" /></label>
        <label className="block text-sm">{L(locale, "إلى يوم", "To")}<input type="date" name="to" defaultValue={f.to} className="input mt-1" /></label>
        <label className="col-span-2 flex items-center gap-2 self-end rounded-xl bg-paper p-3 text-sm lg:col-span-1"><input type="checkbox" name="views" value="1" defaultChecked={f.views} className="h-4 w-4 accent-[#a32035]" />{L(locale, "أظهر أيضًا فتح الصفحات والدخول", "Also show page views and sign-ins")}</label>
      </AutoForm>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className="card p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <p className="font-bold">{r.action}</p>
              <p className="whitespace-nowrap text-xs text-muted">{fmtDateTime(r.at, locale)}</p>
            </div>
            {(r.about || r.detail) && (
              <p className="mt-1 text-sm">
                {r.about && (r.href ? <Link href={r.href} className="font-semibold text-crimson underline">{r.about}</Link> : <span className="font-semibold">{r.about}</span>)}
                {r.about && r.detail && " · "}<span className="break-words">{r.detail}</span>
              </p>
            )}
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="chip bg-paper">{GROUPS[r.group]?.name[i]}</span>
              {r.who
                ? <><span className="font-semibold">{r.who.name || L(locale, "بدون اسم", "No name")}</span><span className="text-muted" dir="ltr">{r.who.email}</span>
                  <span className="text-xs text-muted">{r.who.patient ? L(locale, "مريض", "patient") : r.who.role}</span></>
                : <span className="text-muted">{L(locale, "النظام (تلقائي)", "The system (automatic)")}</span>}
            </p>
          </li>
        ))}
        {!rows.length && <li className="card p-6 text-center text-muted">{L(locale, "لا توجد إجراءات بهذه الاختيارات.", "No actions match these choices.")}</li>}
      </ul>
      <div className="flex justify-between gap-2">
        {f.before ? <Link className="btn btn-secondary" href={`/dashboard/audit?${q({})}`}>{L(locale, "الأحدث", "Newest")}</Link> : <span />}
        {more && <Link className="btn btn-secondary" href={`/dashboard/audit?${q({ before: String(more) })}`}>{L(locale, "الأقدم", "Older")}</Link>}
      </div>
    </div>
  );
}
