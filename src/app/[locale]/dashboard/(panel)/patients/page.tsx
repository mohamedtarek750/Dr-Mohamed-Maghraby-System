import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { searchPatients, possibleMatches } from "@/server/services/patients";
import { ActionButton, Section } from "@/components/dash/kit";
import { mergeIntoAccountAction } from "@/app/actions/staff";
import { L, fileNo } from "@/lib/l";

export default async function Patients({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, "patients.view");
  const { q } = await searchParams;
  const rows = await searchPatients(q?.slice(0, 80) ?? "", 50, { byPhone: v.perms.has("patients.view_contact") });
  const matches = v.perms.has("patients.link_account") ? await possibleMatches() : [];
  const contact = v.perms.has("patients.view_contact");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{L(locale, "المرضى", "Patients")}</h1>
        <span className="flex flex-wrap gap-2">
          {v.perms.has("bookings.export") && <a href="/api/export/bookings" className="btn btn-secondary btn-sm">{L(locale, "تنزيل كل الحجوزات", "Download all bookings")}</a>}
          {v.perms.has("reports.profit") && contact && <a href="/api/export/backup" className="btn btn-secondary btn-sm">{L(locale, "نسخة احتياطية كاملة", "Full backup")}</a>}
        </span>
      </div>
      <form className="flex gap-2"><input name="q" defaultValue={q} className="input" placeholder={L(locale, "الاسم أو رقم الموبايل أو رقم الملف أو رقم الحجز", "Name, mobile, file no. or booking code")} /><button className="btn btn-primary">{L(locale, "بحث", "Search")}</button></form>
      {matches.length > 0 && (
        <Section title={L(locale, "تطابق محتمل (نفس رقم الهاتف)", "Possible matches (same phone number)")}>
          <p className="mb-2 text-xs text-muted">{L(locale, "الرقم غير مُتحقق منه، لذلك لا يتم الربط تلقائيًا أبدًا. افتحي الملفين وتأكدي أنهما نفس الشخص (الاسم والسن والحجوزات) قبل الدمج.", "Phone numbers are unverified, so records are never linked automatically. Check before confirming.")}</p>
          <ul className="space-y-2 text-sm">
            {matches.map((m) => (
              <li key={m.profile_id + m.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-paper p-2">
                <span className="space-x-1 rtl:space-x-reverse">
                  <Link href={`/dashboard/patients/${m.profile_id}`} className="text-crimson underline">{m.full_name}</Link>
                  <span>↔</span>
                  {m.account_profile_id ? <Link href={`/dashboard/patients/${m.account_profile_id}`} className="text-crimson underline">{m.account_profile_name || m.account_name || m.email}</Link> : <span>{m.account_name || m.email}</span>}
                  {contact && <span dir="ltr">({m.phone})</span>}
                </span>
                <ActionButton action={mergeIntoAccountAction.bind(null, m.profile_id, m.user_id)} confirmText={m.account_profile_id ? L(locale, `دمج ملف «${m.full_name}» في ملف «${m.account_profile_name ?? ""}» ونقل كل الحجوزات والمستندات إلى حساب المريض؟ تأكد أنهما نفس الشخص.`, `Merge “${m.full_name}” into “${m.account_profile_name ?? ""}” and move all bookings and documents to the patient's account? Make sure they are the same person.`) : L(locale, `ربط ملف «${m.full_name}» بحساب ${m.account_name || m.email}؟`, `Link “${m.full_name}” to ${m.account_name || m.email}'s account?`)}>{m.account_profile_id ? L(locale, "دمج في ملف واحد", "Merge into one") : L(locale, "ربط بالحساب", "Link to account")}</ActionButton>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <div className="card divide-y divide-line">
        {rows.map((p) => (
          <Link key={p.id} href={`/dashboard/patients/${p.id}`} className="flex items-center justify-between gap-2 p-3 hover:bg-paper">
            <span className="font-semibold text-crimson underline underline-offset-4">{p.fullName} <span className="font-mono text-xs text-muted" dir="ltr">{fileNo(p.fileNo)}</span></span>
            <span className="text-sm text-muted">{contact && <span dir="ltr">{p.phone}</span>}{p.age != null && ` · ${L(locale, `${p.age} سنة`, `${p.age} y`)}`} <span className="btn btn-secondary btn-sm ms-2 border-crimson text-crimson">{L(locale, "فتح الملف", "Open file")}</span></span>
          </Link>
        ))}
        {!rows.length && <p className="p-3 text-muted">{L(locale, "لا توجد نتائج.", "No results.")}</p>}
      </div>
    </div>
  );
}
