import { THEME_INIT, ThemeScope } from "@/components/theme";
import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { DashNav } from "@/components/dash/nav";
import { ToastHost } from "@/components/dash/ui";
import { TestBanner } from "@/components/site-chrome";
import { isTestMode } from "@/server/providers/payment";
import { L } from "@/lib/l";
import { ALL_PERMISSIONS, type Permission } from "@/server/lib/permissions";

export const metadata = { robots: { index: false, follow: false }, title: "Dashboard" };

export default async function PanelLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale);
  (await import("@/server/services/bookings")).sweepSoon(); // expired transfer holds are closed during the day too
  const items: { href: string; label: string; icon: string; group: string; perm?: Permission[]; owner?: boolean }[] = [
    { group: "today", icon: "home", href: "/dashboard", label: L(locale, "الرئيسية", "Home") },
    { group: "today", icon: "stethoscope", href: "/dashboard/clinic-day", label: L(locale, "عيادة اليوم", "Clinic today"), perm: ["visits.mark_seen"] },
    { group: "today", icon: "plus", href: "/dashboard/new-booking", label: L(locale, "حجز جديد", "New booking"), perm: ["bookings.create_manual"] },
    { group: "today", icon: "wallet", href: "/dashboard/transfers", label: L(locale, "تحويلات تنتظر التأكيد", "Transfers to confirm"), perm: ["bookings.confirm_transfer"] },
    { group: "today", icon: "phone", href: "/dashboard/calls", label: L(locale, "مكالمات التأكيد", "Confirmation calls"), perm: ["bookings.set_call_status"] },
    { group: "records", icon: "calendar", href: "/dashboard/calendar", label: L(locale, "حجوزات الأسبوع", "This week's bookings"), perm: ["schedule.view", "bookings.view_occupancy"] },
    { group: "records", icon: "users", href: "/dashboard/patients", label: L(locale, "المرضى", "Patients"), perm: ["patients.view"] },
    { group: "records", icon: "repeat", href: "/dashboard/followup", label: L(locale, "مرضى لم يعودوا", "Patients who didn't return"), perm: ["patients.followup"] },
    { group: "records", icon: "globe", href: "/dashboard/countries", label: L(locale, "المرضى حسب البلد", "Patients by country"), perm: ["reports.countries"] },
    { group: "money", icon: "profit", href: "/dashboard/profit", label: L(locale, "الأرباح", "Profit"), perm: ["reports.profit"] },
    { group: "money", icon: "receipt", href: "/dashboard/expenses", label: L(locale, "المصاريف والمرتبات", "Expenses & salaries"), perm: ["expenses.manage"] },
    { group: "money", icon: "chart", href: "/dashboard/finance", label: L(locale, "الإيرادات", "Revenue"), perm: ["reports.financial"] },
    { group: "settings", icon: "clock", href: "/dashboard/schedule", label: L(locale, "مواعيد العمل", "Working hours"), perm: ["schedule.manage", "schedule.manage_exceptions"] },
    { group: "settings", icon: "settings", href: "/dashboard/clinic", label: L(locale, "الأسعار وإعدادات العيادة", "Prices & clinic settings"), perm: ["branches.manage", "prices.manage", "payment_methods.manage", "policies.manage", "contact.manage"] },
    { group: "settings", icon: "file", href: "/dashboard/content", label: L(locale, "نصوص الموقع", "Website text"), perm: ["content.manage"] },
    { group: "settings", icon: "video", href: "/dashboard/questions", label: L(locale, "أسئلة وإجابات", "Questions & answers"), perm: ["content.manage"] },
    { group: "settings", icon: "mail", href: "/dashboard/emails", label: L(locale, "رسائل البريد", "E-mails"), owner: true },
    { group: "settings", icon: "shield", href: "/dashboard/users", label: L(locale, "الموظفون والصلاحيات", "Staff & permissions"), perm: ["users.view", "users.manage", "roles.manage"] },
    { group: "more", icon: "history", href: "/dashboard/audit", label: L(locale, "سجل العمليات", "Activity log"), perm: ["audit.view"] },
    { group: "more", icon: "mail", href: "/dashboard/outbox", label: L(locale, "سجل الرسائل المرسلة", "Sent e-mails log"), perm: ["email_outbox.view"] },
    { group: "more", icon: "user", href: "/dashboard/me", label: L(locale, "حسابي", "My account") },
  ];
  const groups = { today: L(locale, "شغل اليوم", "Today"), records: L(locale, "الحجوزات والمرضى", "Bookings & patients"), money: L(locale, "الفلوس", "Money"), settings: L(locale, "الإعدادات", "Settings"), more: L(locale, "المزيد", "More") };
  // The doctor (Owner) sees a calm menu: daily front-desk screens live in a collapsed "More" section.
  const isOwner = ALL_PERMISSIONS.every((p) => v.perms.has(p));
  const hiddenForOwner = ["/dashboard/new-booking", "/dashboard/transfers", "/dashboard/calls", "/dashboard/refunds", "/dashboard/audit", "/dashboard/outbox"];
  if (isOwner) for (const i of items) if (hiddenForOwner.includes(i.href)) i.group = "more";
  const visible = items.filter((i) => (i.owner ? isOwner : !i.perm || i.perm.some((p) => v.perms.has(p)))).map(({ owner: _owner, ...i }) => i);
  return (
    <div className="min-h-dvh bg-paper">
      <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      <ThemeScope />
      <ToastHost><DashNav groups={groups} items={visible} name={v.user.name || v.user.email} banner={isTestMode() ? <TestBanner locale={locale} /> : undefined}>{children}</DashNav></ToastHost>
    </div>
  );
}
