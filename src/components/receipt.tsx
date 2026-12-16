import Image from "next/image";
import { whenLabel } from "@/lib/when";
import { fmtDate, fmtDateTime } from "@/server/lib/time";
import type { Receipt } from "@/server/services/receipts";
import { L, fileNo, money } from "@/lib/l";
import { PrintButton } from "./receipt-print";

type Clinic = { identity: { nameAr: string; nameEn: string; doctorAr: string; doctorEn: string }; contact: { numbers: string[] } };

/**
 * A payment receipt on one sheet: who paid, for which visit, how and when. Built for paper: black on white, no site
 * chrome; the buttons above it stay off the printed page.
 */
export function ReceiptSheet({ r, c, locale, back }: { r: Receipt; c: Clinic; locale: string; back: string }) {
  const en = locale === "en";
  const t = (x: [string, string]) => x[en ? 1 : 0];
  const { b, s, br, p } = r;
  const visit = b.visitType === "emergency" ? L(locale, "طوارئ", "Emergency") : b.visitType === "urgent" ? L(locale, "كشف مستعجل", "Urgent visit") : L(locale, "كشف عادي", "Regular visit");
  const row = (label: string, value: React.ReactNode) => (<div><dt className="text-xs text-neutral-500">{label}</dt><dd className="font-semibold">{value}</dd></div>);
  return (
    <div className="min-h-dvh bg-neutral-100 px-4 py-6 text-neutral-900 print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-2xl items-center justify-between gap-2 print:hidden">
        <a href={back} className="btn btn-secondary btn-sm">{L(locale, "رجوع", "Back")}</a>
        <PrintButton label={L(locale, "طباعة أو حفظ كملف", "Print or save as a file")} />
      </div>
      <article className="relative mx-auto max-w-2xl overflow-hidden rounded-2xl border border-neutral-300 bg-white p-6 sm:p-8 print:max-w-none print:rounded-none print:border-0 print:p-0">
        {r.test && <p aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center text-6xl font-black text-neutral-200 [transform:rotate(-24deg)]">{L(locale, "تجريبي", "TEST")}</p>}
        <header className="relative flex items-start justify-between gap-4 border-b border-neutral-300 pb-5">
          <div className="flex items-center gap-3">
            <Image src="/brand/avatar-v2.png" alt="" width={56} height={56} className="h-14 w-14 rounded-full object-cover" />
            <div>
              <p className="text-lg font-bold">{en ? c.identity.doctorEn : c.identity.doctorAr}</p>
              <p className="text-xs text-neutral-600">{en ? c.identity.nameEn : c.identity.nameAr}</p>
            </div>
          </div>
          <div className="shrink-0 text-end">
            <p className="text-xl font-bold">{L(locale, "إيصال دفع", "Payment receipt")}</p>
            <p className="font-mono text-sm" dir="ltr">{b.code}</p>
          </div>
        </header>

        <dl className="relative mt-5 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
          {row(L(locale, "المريض", "Patient"), p.fullName)}
          {row(L(locale, "رقم الملف", "File number"), <span className="font-mono" dir="ltr">{fileNo(p.fileNo)}</span>)}
          {row(L(locale, "الزيارة", "Visit"), `${visit} · ${en ? br.nameEn : br.nameAr}`)}
          {row(L(locale, "موعد الزيارة", "Visit date"), <>{fmtDate(s.date, locale)}<span className="block text-xs font-normal text-neutral-600">{whenLabel(locale, br, s, b)}</span></>)}
          {row(L(locale, "تاريخ الإيصال", "Receipt date"), fmtDateTime(r.issuedAt, locale))}
          {row(L(locale, "قيمة الكشف", "Visit fee"), money(b.price, locale))}
        </dl>

        <table className="relative mt-6 w-full text-sm">
          <thead>
            <tr className="border-y border-neutral-300 text-start text-xs text-neutral-500">
              <th className="py-2 pe-3 text-start font-medium">{L(locale, "البيان", "For")}</th>
              <th className="py-2 pe-3 text-start font-medium">{L(locale, "طريقة الدفع", "Paid by")}</th>
              <th className="hidden py-2 pe-3 text-start font-medium sm:table-cell print:table-cell">{L(locale, "التاريخ", "Date")}</th>
              <th className="py-2 text-end font-medium">{L(locale, "المبلغ", "Amount")}</th>
            </tr>
          </thead>
          <tbody>
            {r.lines.map((l) => (
              <tr key={l.id} className="border-b border-neutral-200 align-top">
                <td className="py-2.5 pe-3">{t(l.what)}</td>
                <td className="py-2.5 pe-3">
                  {t(l.method)}
                  {l.online && <span className="block text-xs text-neutral-600">{L(locale, "دفع إلكتروني عبر بوابة الدفع", "Paid online through the payment gateway")}</span>}
                  {l.ref && <span className="block text-xs text-neutral-600">{L(locale, "رقم العملية: ", "Transaction no.: ")}<span className="font-mono" dir="ltr">{l.ref}</span></span>}
                  <span className="block text-xs text-neutral-600 sm:hidden print:hidden">{fmtDateTime(l.at, locale)}</span>
                </td>
                <td className="hidden py-2.5 pe-3 whitespace-nowrap sm:table-cell print:table-cell">{fmtDateTime(l.at, locale)}</td>
                <td className="py-2.5 text-end font-semibold whitespace-nowrap">{money(l.amount, locale)}</td>
              </tr>
            ))}
            {r.returned.map((x) => (
              <tr key={x.id} className="border-b border-neutral-200 align-top">
                <td className="py-2.5 pe-3">{L(locale, "مبلغ مسترد", "Amount returned")}</td>
                <td className="py-2.5 pe-3">{x.method ? t(x.method) : "—"}{x.ref && <span className="block text-xs text-neutral-600">{L(locale, "رقم العملية: ", "Transaction no.: ")}<span className="font-mono" dir="ltr">{x.ref}</span></span>}<span className="block text-xs text-neutral-600 sm:hidden print:hidden">{fmtDateTime(x.at, locale)}</span></td>
                <td className="hidden py-2.5 pe-3 whitespace-nowrap sm:table-cell print:table-cell">{fmtDateTime(x.at, locale)}</td>
                <td className="py-2.5 text-end font-semibold whitespace-nowrap">−{money(x.amount, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="relative mt-3 flex items-baseline justify-end gap-4 font-bold">
          <span>{r.back > 0 ? L(locale, "صافي المدفوع", "Net paid") : L(locale, "إجمالي المدفوع", "Total paid")}</span>
          <span className="text-lg whitespace-nowrap">{money(r.net, locale)}</span>
        </p>

        <footer className="relative mt-8 border-t border-neutral-300 pt-4 text-xs text-neutral-600">
          <p>{L(locale, "إيصال إلكتروني صادر من نظام حجز العيادة، وليس فاتورة ضريبية.", "An electronic receipt issued by the clinic's booking system. It is not a tax invoice.")}</p>
          {c.contact.numbers.length > 0 && <p className="mt-1">{L(locale, "للاستفسار: ", "Enquiries: ")}<span dir="ltr">{c.contact.numbers.slice(0, 2).join(" · ")}</span></p>}
        </footer>
      </article>
    </div>
  );
}
