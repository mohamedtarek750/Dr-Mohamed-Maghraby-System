import { NextResponse } from "next/server";
import { PaymobPaymentProvider } from "@/server/providers/payment";
import { processGatewayResult } from "@/server/services/payments";
import { audit } from "@/server/lib/audit";

/** Paymob "transaction processed" callback. HMAC-verified, idempotent; the only way a gateway booking is confirmed. */
export async function POST(req: Request) {
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad_json" }, { status: 400 }); }
  const parsed = new PaymobPaymentProvider().parseWebhook(body, new URL(req.url).searchParams);
  if (!parsed) {
    await audit(null, "payment.webhook_rejected", "payment", null, { reason: "bad_signature" });
    return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  }
  const outcome = await processGatewayResult(parsed, "paymob");
  return NextResponse.json({ outcome });
}

/** Browser redirect (GET) is informational only. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  return NextResponse.redirect(new URL(`/pay/return?ref=${encodeURIComponent(u.searchParams.get("merchant_order_id") || "")}`, u.origin));
}
