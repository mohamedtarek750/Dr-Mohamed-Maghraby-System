import { createHmac } from "node:crypto";
import { env } from "../lib/env";
import { safeEqual, sign } from "../lib/crypto";

export type CheckoutInput = {
  paymentId: string;
  bookingCode: string;
  amount: number; // EGP (integer pounds)
  currency: string;
  methodKeys: string[];
  integrationIds: number[];
  customer: { name: string; email: string; phone: string };
  description: string;
  /** When the place kept for this payment is released: the payment link should stop working then too. */
  expiresAt?: Date;
};
export type CheckoutResult = { redirectUrl: string; providerRef?: string };
export type GatewayResult = {
  paymentId: string;
  txnId: string;
  amountCents: number;
  currency: string;
  success: boolean;
  pending: boolean;
  method?: string;
  /** The gateway's own order number (signed by Paymob's HMAC); must match the order made for this payment. */
  orderId?: string;
  raw: unknown;
};

export interface PaymentProvider {
  name: "mock" | "paymob";
  createCheckout(i: CheckoutInput): Promise<CheckoutResult>;
  /** Verify a server-to-server callback and normalise it. Returns null if the signature is invalid. */
  parseWebhook(body: unknown, query: URLSearchParams, headers: Headers): GatewayResult | null;
  refund(txnId: string, amount: number): Promise<{ ref: string }>;
  /** Ask the gateway directly what happened to a payment (safety net if its callback never arrived). */
  inquire?(paymentId: string): Promise<GatewayResult | null>;
}

/* ------------------------------ Mock ------------------------------ */
export const mockSignature = (payload: string) => sign(`mock-webhook:${payload}`);

export class MockPaymentProvider implements PaymentProvider {
  name = "mock" as const;
  async createCheckout(i: CheckoutInput): Promise<CheckoutResult> {
    return { redirectUrl: `/pay/mock/${i.paymentId}`, providerRef: `mock_${i.paymentId}` };
  }
  parseWebhook(body: unknown, _q: URLSearchParams, headers: Headers): GatewayResult | null {
    const b = body as { paymentId: string; txnId: string; amountCents: number; currency: string; outcome: string };
    const payload = JSON.stringify({ paymentId: b.paymentId, txnId: b.txnId, amountCents: b.amountCents, currency: b.currency, outcome: b.outcome });
    const sig = headers.get("x-mock-signature") || "";
    if (!safeEqual(sig, mockSignature(payload))) return null;
    return {
      paymentId: b.paymentId, txnId: b.txnId, amountCents: b.amountCents, currency: b.currency,
      success: b.outcome === "succeed", pending: b.outcome === "pending", method: "mock", raw: b,
    };
  }
  async refund(txnId: string) { return { ref: `mock_refund_${txnId}` }; }
}

/* ------------------------------ Paymob ------------------------------ */
// Unified Checkout (Intention API): https://developers.paymob.com
const PAYMOB_BASE = process.env.PAYMOB_BASE_URL || "https://accept.paymob.com";

/** Fields concatenated (in this order) to compute the HMAC of a "transaction processed" callback. */
export const PAYMOB_HMAC_FIELDS = [
  "amount_cents", "created_at", "currency", "error_occured", "has_parent_transaction", "id", "integration_id",
  "is_3d_secure", "is_auth", "is_capture", "is_refunded", "is_standalone_payment", "is_voided", "order.id", "owner",
  "pending", "source_data.pan", "source_data.sub_type", "source_data.type", "success",
];
const pick = (o: Record<string, unknown>, path: string): unknown => path.split(".").reduce<unknown>((a, k) => (a as Record<string, unknown> | undefined)?.[k], o);

export function paymobHmac(obj: Record<string, unknown>, secret: string) {
  const s = PAYMOB_HMAC_FIELDS.map((f) => { const v = pick(obj, f); return v === undefined || v === null ? "" : String(v); }).join("");
  return createHmac("sha512", secret).update(s).digest("hex");
}

const orderIdOf = (o: Record<string, unknown>) => {
  const v = typeof o.order === "object" && o.order ? (o.order as Record<string, unknown>).id : o.order;
  return v === undefined || v === null || v === "" ? undefined : String(v);
};

export class PaymobPaymentProvider implements PaymentProvider {
  name = "paymob" as const;
  private secret = () => process.env.PAYMOB_SECRET_KEY || "";
  async createCheckout(i: CheckoutInput): Promise<CheckoutResult> {
    const [first, ...rest] = i.customer.name.trim().split(/\s+/);
    const res = await fetch(`${PAYMOB_BASE}/v1/intention/`, {
      method: "POST",
      headers: { Authorization: `Token ${this.secret()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: i.amount * 100,
        currency: i.currency,
        payment_methods: i.integrationIds,
        items: [{ name: i.description, amount: i.amount * 100, description: i.bookingCode, quantity: 1 }],
        billing_data: {
          first_name: first || "Patient", last_name: rest.join(" ") || "-", email: i.customer.email || "na@example.com",
          phone_number: i.customer.phone || "NA", country: "EG", city: "NA", street: "NA", building: "NA", floor: "NA", apartment: "NA",
        },
        special_reference: i.paymentId,
        // the checkout stops accepting payment when the place kept for it ends (seconds; Paymob's minimum is about a minute)
        ...(i.expiresAt ? { expiration: Math.max(60, Math.floor((i.expiresAt.getTime() - Date.now()) / 1000)) } : {}),
        notification_url: `${env.appUrl()}/api/webhooks/paymob`,
        redirection_url: `${env.appUrl()}/pay/return?ref=${encodeURIComponent(i.paymentId)}`,
        extras: { booking_code: i.bookingCode },
      }),
    });
    if (!res.ok) throw new Error(`paymob_intention_${res.status}`);
    const j = (await res.json()) as { client_secret: string; id: string; intention_order_id?: number | string };
    const url = `${PAYMOB_BASE}/unifiedcheckout/?publicKey=${encodeURIComponent(process.env.PAYMOB_PUBLIC_KEY || "")}&clientSecret=${encodeURIComponent(j.client_secret)}`;
    // keep Paymob's order number: the callback's signature covers it (it does not cover our own reference)
    return { redirectUrl: url, providerRef: j.intention_order_id != null ? `order:${j.intention_order_id}` : String(j.id) };
  }
  async inquire(paymentId: string): Promise<GatewayResult | null> {
    const apiKey = process.env.PAYMOB_API_KEY;
    if (!apiKey) throw new Error("PAYMOB_API_KEY not configured");
    const auth = await fetch(`${PAYMOB_BASE}/api/auth/tokens`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ api_key: apiKey }) });
    if (!auth.ok) throw new Error(`paymob_auth_${auth.status}`);
    const { token } = (await auth.json()) as { token: string };
    const res = await fetch(`${PAYMOB_BASE}/api/ecommerce/orders/transaction_inquiry`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ merchant_order_id: paymentId }),
    });
    if (res.status === 404) return null; // the patient never paid (left the payment page)
    if (!res.ok) throw new Error(`paymob_inquiry_${res.status}`);
    const o = (await res.json()) as Record<string, unknown>;
    if (!o?.id) return null;
    return { paymentId, txnId: String(o.id), amountCents: Number(o.amount_cents), currency: String(o.currency), orderId: orderIdOf(o),
      success: o.success === true || o.success === "true", pending: o.pending === true || o.pending === "true", method: String(pick(o, "source_data.type") || ""), raw: o };
  }
  parseWebhook(body: unknown, query: URLSearchParams): GatewayResult | null {
    const b = body as { type?: string; obj?: Record<string, unknown> };
    if (!b?.obj || (b.type && b.type !== "TRANSACTION")) return null;
    const hmac = query.get("hmac") || "";
    const secret = process.env.PAYMOB_HMAC_SECRET || "";
    if (!secret) return null; // never trust a callback that cannot be verified
    const expected = paymobHmac(b.obj, secret);
    if (!hmac || !safeEqual(hmac.toLowerCase(), expected)) return null;
    const o = b.obj;
    const order = (o.order || {}) as Record<string, unknown>;
    const ref = String(order.merchant_order_id || pick(o, "payment_key_claims.extra.special_reference") || order.special_reference || "");
    return {
      paymentId: ref.replace(/_\d+$/, ""),
      txnId: String(o.id),
      amountCents: Number(o.amount_cents),
      currency: String(o.currency),
      success: o.success === true || o.success === "true",
      pending: o.pending === true || o.pending === "true",
      method: String(pick(o, "source_data.type") || ""),
      orderId: orderIdOf(o),
      raw: o,
    };
  }
  async refund(txnId: string, amount: number) {
    const res = await fetch(`${PAYMOB_BASE}/api/acceptance/void_refund/refund`, {
      method: "POST",
      headers: { Authorization: `Token ${this.secret()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ transaction_id: Number(txnId), amount_cents: amount * 100 }),
    });
    if (!res.ok) throw new Error(`paymob_refund_${res.status}`);
    const j = (await res.json()) as { id?: number | string };
    return { ref: String(j.id ?? txnId) };
  }
}

export function paymentProvider(name = env.paymentProvider()): PaymentProvider {
  if (name === "paymob") return new PaymobPaymentProvider();
  if (env.isProd() && !env.allowMock()) throw new Error("mock_payments_disabled_in_production");
  return new MockPaymentProvider();
}
export const isTestMode = () => env.paymentProvider() === "mock";
