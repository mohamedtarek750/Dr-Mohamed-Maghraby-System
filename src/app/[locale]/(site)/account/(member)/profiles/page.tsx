import { setRequestLocale } from "next-intl/server";
import { requirePatient } from "@/server/web/current";
import { myProfiles } from "@/server/services/patients";
import { ProfilesEditor } from "@/components/account-extra";
import { L } from "@/lib/l";

export default async function Profiles({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const profiles = await myProfiles(v.user.id);
  return (
    <div>
      <h1 className="text-xl font-bold">{L(locale, "المرضى في حسابك", "Patients in your account")}</h1>
      <p className="mt-1 text-sm text-muted">{L(locale, "يمكنك الحجز لأكثر من شخص، مثل طفل أو قريب مسن.", "You can book for more than one person, such as a child or an elderly relative.")}</p>
      <div className="mt-4"><ProfilesEditor profiles={profiles.map((p) => ({ id: p.id, fullName: p.fullName, age: p.age, phone: p.phone, gender: p.gender }))} /></div>
    </div>
  );
}
