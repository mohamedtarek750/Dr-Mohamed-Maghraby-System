import { setRequestLocale } from "next-intl/server";
import { requirePatient } from "@/server/web/current";
import { myProfiles } from "@/server/services/patients";
import { AccountSettings, ProfilesEditor, SettingGroup } from "@/components/account-extra";
import { L } from "@/lib/l";

export default async function Settings({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const profiles = await myProfiles(v.user.id);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "الإعدادات", "Settings")}</h1>
      <SettingGroup id="patients" title={L(locale, "المرضى في حسابك", "Patients in your account")}>
        <div className="py-3">
          <p className="mb-3 text-sm text-muted">{L(locale, "يمكنك الحجز لأكثر من شخص، مثل طفل أو قريب مسن. تاريخ الميلاد يحسب السن تلقائيًا.", "You can book for more than one person. The date of birth works out the age by itself.")}</p>
          <ProfilesEditor profiles={profiles.map((p) => ({ id: p.id, fullName: p.fullName, age: p.age, phone: p.phone, gender: p.gender, birthDate: p.birthDate, medications: p.medications }))} />
        </div>
      </SettingGroup>
      <AccountSettings user={{ email: v.user.email, phone: v.user.phone ?? "", name: v.user.name, locale: v.user.locale, totp: v.user.totpEnabled, emailOtp: v.user.emailOtp2fa, deletionRequested: !!v.user.deletionRequestedAt }} />
    </div>
  );
}
