import { setRequestLocale } from "next-intl/server";
import { asc, eq } from "drizzle-orm";
import { openBookingsOfBranch, placesOfBranch } from "@/server/services/admin";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { getSettings } from "@/server/services/settings";
import { ClinicSettings } from "@/components/dash/clinic-settings";
import { env } from "@/server/lib/env";
import { L } from "@/lib/l";

export default async function Clinic({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, ["roles.manage", "branches.manage", "prices.manage", "payment_methods.manage", "policies.manage", "contact.manage"]);
  const has = (p: string) => v.perms.has(p as never);
  const branches = await db.select().from(schema.branches).orderBy(asc(schema.branches.sort));
  const prices = await db.select().from(schema.branchPrices);
  const methods = await db.select().from(schema.paymentMethods).orderBy(asc(schema.paymentMethods.sort));
  const s = await getSettings(["policy", "contact", "transfer", "identity", "onlineSeats", "clinicRules", "monthlyReport", "weeklyDigest"]);
  const branchPlaces = Object.fromEntries(await Promise.all(branches.filter((b) => !b.isOnline).map(async (b) => [b.id, await placesOfBranch(b.id)] as const)));
  const [own] = await db.select({ o: schema.roles.isOwner }).from(schema.roles).where(eq(schema.roles.id, v.user.roleId ?? "00000000-0000-0000-0000-000000000000"));
  const owner = !!own?.o;
  const open = owner ? Object.fromEntries(await Promise.all(branches.map(async (b) => [b.id, await openBookingsOfBranch(b.id)] as const))) : {};
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "إعدادات العيادة", "Clinic settings")}</h1>
        <p className="text-sm text-muted">{L(locale, "كل تغيير يظهر للمرضى على الموقع فورًا.", "Every change shows on the website immediately.")}</p>
      </div>
      <ClinicSettings
        branches={branches.map((b) => ({ id: b.id, slug: b.slug, nameAr: b.nameAr, nameEn: b.nameEn, addressAr: b.addressAr, addressEn: b.addressEn, landmarksAr: b.landmarksAr, landmarksEn: b.landmarksEn, mapUrl: b.mapUrl, isOnline: b.isOnline, active: b.active, sort: b.sort }))}
        prices={prices.map((p) => ({ branchId: p.branchId, visitType: p.visitType, price: p.price, offered: p.offered }))}
        methods={methods.map((m) => ({ key: m.key, nameAr: m.nameAr, nameEn: m.nameEn, enabled: m.enabled, instant: m.instant, channel: m.channel, instructionsAr: m.instructionsAr, instructionsEn: m.instructionsEn,
          configured: !m.integrationEnv || !!process.env[m.integrationEnv] || env.paymentProvider() === "mock" }))}
        policy={s.policy} contact={s.contact} transfer={s.transfer} identity={s.identity} onlineSeats={s.onlineSeats} branchPlaces={branchPlaces} clinicRules={s.clinicRules} monthlyReport={s.monthlyReport} weeklyDigest={s.weeklyDigest} openBookings={open}
        gatewayStatus={{
          live: env.paymentProvider() === "paymob", mockAllowed: env.allowMock(),
          keys: ["PAYMOB_SECRET_KEY", "PAYMOB_PUBLIC_KEY", "PAYMOB_HMAC_SECRET", "PAYMOB_API_KEY", ...methods.filter((m) => m.enabled && m.integrationEnv).map((m) => m.integrationEnv!)]
            .map((k) => ({ key: k, set: !!process.env[k] })),
          callbackUrl: `${env.appUrl()}/api/webhooks/paymob`, returnUrl: `${env.appUrl()}/pay/return`,
        }}
        can={{ branches: has("branches.manage"), prices: has("prices.manage"), methods: has("payment_methods.manage"), policies: has("policies.manage"), contact: has("contact.manage"), content: has("content.manage"), owner }} />
    </div>
  );
}
