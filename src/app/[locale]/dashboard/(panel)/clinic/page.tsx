import { setRequestLocale } from "next-intl/server";
import { asc } from "drizzle-orm";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { getSettings } from "@/server/services/settings";
import { ClinicSettings } from "@/components/dash/clinic-settings";
import { env } from "@/server/lib/env";
import { L } from "@/lib/l";

export default async function Clinic({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, ["branches.manage", "prices.manage", "payment_methods.manage", "policies.manage", "contact.manage"]);
  const has = (p: string) => v.perms.has(p as never);
  const branches = await db.select().from(schema.branches).orderBy(asc(schema.branches.sort));
  const prices = await db.select().from(schema.branchPrices);
  const methods = await db.select().from(schema.paymentMethods).orderBy(asc(schema.paymentMethods.sort));
  const s = await getSettings(["policy", "contact", "transfer", "identity", "onlinePricing", "onlineRules"]);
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
        policy={s.policy} contact={s.contact} transfer={s.transfer} identity={s.identity} onlinePricing={s.onlinePricing} onlineRules={s.onlineRules}
        can={{ branches: has("branches.manage"), prices: has("prices.manage"), methods: has("payment_methods.manage"), policies: has("policies.manage"), contact: has("contact.manage"), content: has("content.manage") }} />
    </div>
  );
}
