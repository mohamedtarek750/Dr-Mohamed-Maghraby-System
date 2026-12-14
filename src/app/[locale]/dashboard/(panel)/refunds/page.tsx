import { redirect } from "@/i18n/navigation";

/** Refund requests were removed: money is returned after agreeing with the patient on WhatsApp, and recorded on the booking page. */
export default async function Refunds({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect({ href: "/dashboard", locale });
}
