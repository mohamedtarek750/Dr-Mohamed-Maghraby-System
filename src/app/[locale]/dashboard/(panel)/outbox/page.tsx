import { setRequestLocale } from "next-intl/server";
import { desc, ilike } from "drizzle-orm";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { fmtDateTime } from "@/server/lib/time";
import { L } from "@/lib/l";

export default async function Outbox({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale, "email_outbox.view");
  const { q } = await searchParams;
  const rows = await db.select().from(schema.emailOutbox).where(q ? ilike(schema.emailOutbox.to, `%${q.slice(0, 100)}%`) : undefined).orderBy(desc(schema.emailOutbox.createdAt)).limit(200);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "سجل الرسائل المرسلة", "Sent e-mails log")}</h1>
      <p className="text-sm text-muted">{L(locale, "في وضع EMAIL_PROVIDER=log تُحفظ الرسائل هنا بدل إرسالها، ويمكن قراءة رموز التحقق منها.", "With EMAIL_PROVIDER=log emails are stored here instead of being sent, and verification codes can be read from them.")}</p>
      <form className="flex gap-2"><input name="q" defaultValue={q} dir="ltr" className="input" placeholder="email@example.com" /><button className="btn btn-secondary">{L(locale, "بحث", "Search")}</button></form>
      <div className="space-y-2">
        {rows.map((m) => (
          <details key={m.id} className="card p-3">
            <summary className="cursor-pointer text-sm"><b dir="ltr">{m.to}</b> · {m.subject} · <span className="text-muted">{fmtDateTime(m.createdAt, locale)} · {m.status === "failed" ? L(locale, "فشل الإرسال", "Failed") : m.status === "logged" ? L(locale, "مسجَّلة فقط (لم تُرسَل)", "Logged only (not sent)") : L(locale, "أُرسلت", "Sent")}</span></summary>
            <pre className="mt-2 whitespace-pre-wrap text-sm text-ink-soft">{m.body.replace(/(\/dashboard\/invite\/)[^\s]+/g, "$1••••••")}</pre>
            {m.error && <p className="text-sm text-err">{m.error}</p>}
          </details>
        ))}
      </div>
    </div>
  );
}
