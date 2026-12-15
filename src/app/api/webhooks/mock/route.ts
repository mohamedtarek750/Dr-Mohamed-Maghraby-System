import { NextResponse } from "next/server";
import { MockPaymentProvider } from "@/server/providers/payment";
import { mockPaymentsOn, processGatewayResult } from "@/server/services/payments";

export async function POST(req: Request) {
  if (!mockPaymentsOn()) return NextResponse.json({ error: "disabled" }, { status: 404 });
  const text = await req.text();
  let body: unknown;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "bad_json" }, { status: 400 }); }
  const parsed = new MockPaymentProvider().parseWebhook(body, new URL(req.url).searchParams, req.headers);
  if (!parsed) return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  const outcome = await processGatewayResult(parsed, "mock");
  return NextResponse.json({ outcome });
}
