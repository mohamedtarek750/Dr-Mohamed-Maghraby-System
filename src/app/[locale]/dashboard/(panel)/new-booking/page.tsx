import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { getClinicFresh as getClinic } from "@/server/services/clinic";
import { ManualBooking } from "@/components/dash/manual-booking";
import { L } from "@/lib/l";

export default async function NewBooking({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, "bookings.create_manual");
  const c = await getClinic();
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "حجز جديد (واتساب / تليفون)", "New booking (WhatsApp / phone)")}</h1>
      <ManualBooking branches={c.branches.map((b) => ({ id: b.id, name: locale === "en" ? b.nameEn : b.nameAr }))}
        canOverride={v.perms.has("payments.override_amount")} canRecord={v.perms.has("payments.record_manual")} canCreatePatient={v.perms.has("patients.create")} canCourtesy={v.perms.has("bookings.complimentary")} />
    </div>
  );
}
