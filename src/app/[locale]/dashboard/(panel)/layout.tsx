import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { DashNav } from "@/components/dash/nav";
import { TestBanner } from "@/components/site-chrome";
import { isTestMode } from "@/server/providers/payment";
import { L } from "@/lib/l";
import type { Permission } from "@/server/lib/permissions";

export const metadata = { robots: { index: false, follow: false }, title: "Dashboard" };

export default async function PanelLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale);
  const items: { href: string; label: string; perm?: Permission[] }[] = [
    { href: "/dashboard", label: L(locale, "نظرة عامة", "Overview") },
    { href: "/dashboard/calendar", label: L(locale, "التقويم", "Calendar"), perm: ["schedule.view", "bookings.view_occupancy"] },
    { href: "/dashboard/bookings", label: L(locale, "الحجوزات", "Bookings"), perm: ["bookings.view"] },
    { href: "/dashboard/new-booking", label: L(locale, "حجز جديد", "New booking"), perm: ["bookings.create_manual"] },
    { href: "/dashboard/transfers", label: L(locale, "في انتظار التحويل", "Waiting for transfer"), perm: ["bookings.confirm_transfer"] },
    { href: "/dashboard/calls", label: L(locale, "مكالمات التأكيد", "Confirmation calls"), perm: ["bookings.set_call_status"] },
    { href: "/dashboard/patients", label: L(locale, "المرضى", "Patients"), perm: ["patients.view"] },
    { href: "/dashboard/refunds", label: L(locale, "الاسترداد", "Refunds"), perm: ["payments.refund"] },
    { href: "/dashboard/finance", label: L(locale, "المالية", "Finance"), perm: ["reports.financial"] },
    { href: "/dashboard/schedule", label: L(locale, "المواعيد", "Schedule"), perm: ["schedule.manage", "schedule.manage_exceptions"] },
    { href: "/dashboard/clinic", label: L(locale, "إعدادات العيادة", "Clinic settings"), perm: ["branches.manage", "prices.manage", "payment_methods.manage", "policies.manage", "contact.manage"] },
    { href: "/dashboard/content", label: L(locale, "محتوى الموقع", "Website content"), perm: ["content.manage"] },
    { href: "/dashboard/users", label: L(locale, "المستخدمون والأدوار", "Users and roles"), perm: ["users.view", "users.manage", "roles.manage"] },
    { href: "/dashboard/audit", label: L(locale, "سجل العمليات", "Audit log"), perm: ["audit.view"] },
    { href: "/dashboard/outbox", label: L(locale, "الرسائل المرسلة", "Email outbox"), perm: ["email_outbox.view"] },
    { href: "/dashboard/me", label: L(locale, "حسابي", "My account") },
  ];
  const visible = items.filter((i) => !i.perm || i.perm.some((p) => v.perms.has(p)));
  return (
    <div className="min-h-dvh bg-paper">
      <DashNav items={visible} name={v.user.name || v.user.email} banner={isTestMode() ? <TestBanner locale={locale} /> : undefined}>{children}</DashNav>
    </div>
  );
}
