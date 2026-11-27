"use client";
import { useTransition, useState } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { mockOutcomeAction } from "@/app/actions/booking";
import { Alert, useErr } from "./ui/form";
import { L } from "@/lib/l";

export function MockCheckout({ paymentId, bookingId }: { paymentId: string; bookingId: string }) {
  const locale = useLocale(); const router = useRouter(); const err = useErr();
  const [pending, start] = useTransition(); const [e, setE] = useState<string | null>(null);
  const go = (o: "succeed" | "fail" | "pending") => start(async () => {
    const r = await mockOutcomeAction(paymentId, o);
    if (!r.ok) return setE(r.error);
    router.push(`/pay/return?ref=${paymentId}&b=${bookingId}`);
  });
  return (
    <div className="mt-6 grid gap-2">
      {e && <Alert>{err(e)}</Alert>}
      <button className="btn btn-primary" disabled={pending} onClick={() => go("succeed")}>{L(locale, "نجاح الدفع", "Succeed")}</button>
      <button className="btn btn-secondary" disabled={pending} onClick={() => go("fail")}>{L(locale, "فشل الدفع", "Fail")}</button>
      <button className="btn btn-ghost" disabled={pending} onClick={() => go("pending")}>{L(locale, "اتركه معلّقًا", "Leave pending")}</button>
    </div>
  );
}
