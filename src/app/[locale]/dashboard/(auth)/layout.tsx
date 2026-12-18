import { setRequestLocale } from "next-intl/server";
import { getClinicFresh as getClinic } from "@/server/services/clinic";
export default async function AuthLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const c = await getClinic();
  return (
    <div className="grid min-h-dvh place-items-center bg-paper px-4 py-10">
      <div className="w-full max-w-md">
        <p className="mb-4 text-center font-bold text-crimson">{locale === "en" ? c.identity.doctorEn : c.identity.doctorAr}</p>
        <div className="card p-6 sm:p-8">{children}</div>
      </div>
    </div>
  );
}
