import { setRequestLocale } from "next-intl/server";
import { asc } from "drizzle-orm";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { ContentEditor } from "@/components/dash/settings-forms";
import { L } from "@/lib/l";

const LABELS: Record<string, [string, string]> = {
  "home.hero": ["نص الصفحة الرئيسية", "Home page text"], "about.bio": ["نبذة عن الدكتور", "About the doctor"], faq: ["الأسئلة الشائعة (س:/ج:)", "FAQ (Q:/A:)"],
  "legal.privacy": ["سياسة الخصوصية", "Privacy policy"], "legal.terms": ["شروط الاستخدام", "Terms of use"], "legal.disclaimer": ["إخلاء المسؤولية والطوارئ", "Disclaimer and emergency"],
  "legal.telemedicine": ["الموافقة على الاستشارة عن بُعد", "Telemedicine consent"], "legal.cookies": ["ملفات تعريف الارتباط", "Cookie notice"],
};

export default async function Content({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale, "content.manage");
  const blocks = await db.select().from(schema.contentBlocks).orderBy(asc(schema.contentBlocks.key));
  return (
    <div className="space-y-3">
      <h1 className="text-2xl font-bold">{L(locale, "محتوى الموقع", "Website content")}</h1>
      <p className="text-sm text-muted">{L(locale, "سياسة الحجز وصفحة الأسعار تُولّدان تلقائيًا من الإعدادات. يُنصح بمراجعة الصفحات القانونية مع محامٍ قبل الإطلاق.", "The booking policy and prices pages are generated from settings. Have a lawyer review the legal pages before launch.")}</p>
      {blocks.map((b) => <ContentEditor key={b.key} k={b.key} label={`${LABELS[b.key]?.[locale === "en" ? 1 : 0] ?? b.key} · v${b.version}`} ar={b.ar} en={b.en} />)}
    </div>
  );
}
