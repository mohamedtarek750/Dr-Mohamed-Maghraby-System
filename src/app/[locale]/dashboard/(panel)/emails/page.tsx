import { setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { requireStaff } from "@/server/web/current";
import { emailChoices, STAFF_EMAILS } from "@/server/lib/staff-emails";
import { emailAccessList } from "@/server/services/admin";
import { getSettings } from "@/server/services/settings";
import { EmailCenter, StaffEmailAccess } from "@/components/dash/email-center";
import { L } from "@/lib/l";

/** The doctor's e-mails: every automatic e-mail in one place, each switched on or off, with its options beside it. */
export default async function Emails({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale);
  const [role] = v.user.roleId ? await db.select({ isOwner: schema.roles.isOwner }).from(schema.roles).where(eq(schema.roles.id, v.user.roleId)) : [];
  // everyone else chooses their own e-mails on "My account"
  if (!role?.isOwner) return redirect({ href: "/dashboard/me", locale });
  const cfg = await getSettings(["dailyDigest", "weeklyDigest", "monthlyReport", "mailAlerts"]);
  const choices = emailChoices(v.user.emailPrefs, true, () => true);
  const team = await emailAccessList({ id: v.user.id, perms: v.perms as Set<string> });
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "رسائل البريد", "E-mails")}</h1>
        <p className="text-sm text-muted">{L(locale, "كل ما يرسله النظام إلى بريدك في مكان واحد. شغّل ما تريده وأوقف الباقي، واختر موعد كل تقرير ومحتواه.", "Everything the system sends to your inbox, in one place. Switch on what you want, switch off the rest, and choose when each report arrives and what it holds.")}</p>
        <p className="mt-1 text-sm text-muted">{L(locale, "تصل الرسائل إلى", "E-mails go to")} <span dir="ltr" className="font-semibold text-ink">{v.user.email}</span></p>
      </div>
      <EmailCenter
        choices={choices.map((c) => ({ key: c.key, group: c.group, on: c.on, label: locale === "en" ? c.en : c.ar, hint: locale === "en" ? c.hintEn : c.hintAr }))}
        daily={cfg.dailyDigest} weekly={cfg.weeklyDigest} monthly={cfg.monthlyReport} alerts={cfg.mailAlerts} />
      <StaffEmailAccess
        staff={team.map((p) => ({ id: p.id, name: p.name, email: p.email, role: locale === "en" ? p.roleEn : p.roleAr, kinds: p.kinds }))}
        kinds={STAFF_EMAILS.map((k) => ({ key: k.key, group: k.group, label: locale === "en" ? k.en : k.ar }))} />
    </div>
  );
}
