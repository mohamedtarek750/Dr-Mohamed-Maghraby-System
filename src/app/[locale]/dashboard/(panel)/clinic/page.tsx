import { setRequestLocale } from "next-intl/server";
import { asc } from "drizzle-orm";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { getSettings } from "@/server/services/settings";
import { Section } from "@/components/dash/kit";
import { BranchForm, PriceForm, MethodToggle, PolicyForm, ContactForm } from "@/components/dash/settings-forms";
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
  const s = await getSettings(["policy", "contact", "transfer", "identity"]);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "إعدادات العيادة", "Clinic settings")}</h1>
      {(has("branches.manage") || has("prices.manage")) && branches.map((b) => (
        <Section key={b.id} title={locale === "en" ? b.nameEn : b.nameAr}>
          {has("branches.manage") && <BranchForm b={b} />}
          {has("prices.manage") && (
            <div className="mt-4 space-y-2 border-t border-line pt-4">
              <p className="label">{L(locale, "الأسعار (تطبق على الحجوزات الجديدة فقط)", "Prices (apply to new bookings only)")}</p>
              {["regular", "urgent"].map((vt) => { const p = prices.find((x) => x.branchId === b.id && x.visitType === vt); return <PriceForm key={vt} branchId={b.id} visitType={vt} price={p?.price ?? 0} offered={p?.offered ?? false} />; })}
            </div>
          )}
        </Section>
      ))}
      {has("branches.manage") && <Section title={L(locale, "فرع جديد", "New branch")}><BranchForm b={{ id: null, slug: "", nameAr: "", nameEn: "", addressAr: "", addressEn: "", landmarksAr: "", landmarksEn: "", mapUrl: null, isOnline: false, active: true, sort: branches.length + 1 }} /></Section>}
      {has("payment_methods.manage") && (
        <Section title={L(locale, "طرق الدفع", "Payment methods")}>
          <p className="mb-3 text-xs text-muted">{L(locale, "تظهر طريقة البوابة للمرضى فقط إذا كانت مفعّلة ومُعدّ لها Integration ID في متغيرات البيئة (في وضع التجربة تظهر كل الطرق المفعّلة).", "A gateway method is shown to patients only when switched on and its integration ID is configured (in test mode all switched-on methods show).")}</p>
          <div className="grid gap-2">{methods.map((m) => <MethodToggle key={m.key} m={m} configured={!m.integrationEnv || !!process.env[m.integrationEnv] || env.paymentProvider() === "mock"} />)}</div>
        </Section>
      )}
      {has("policies.manage") && <Section title={L(locale, "السياسات", "Policies")}><PolicyForm p={s.policy} /></Section>}
      {has("contact.manage") && <Section title={L(locale, "التواصل والهوية", "Contact and identity")}><ContactForm c={s.contact} t={has("payment_methods.manage") ? s.transfer : null} ident={has("content.manage") ? s.identity : null} /></Section>}
    </div>
  );
}
