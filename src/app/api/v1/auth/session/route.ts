import { z } from "zod";
import { NextResponse } from "next/server";
import { signIn } from "@/server/auth/core";
import { clientIp, currentViewer, setSessionCookie, userAgent } from "@/server/web/current";
import { json, guardWrite } from "../../_lib";

/** Sign in (cookie session). Native apps can reuse the same cookie or the token in the response later. */
export async function POST(req: Request) {
  return json(async () => {
    guardWrite(req);
    const d = z.object({ email: z.string().email(), password: z.string().min(1).max(200) }).parse(await req.json());
    const r = await signIn({ ...d, staff: false, ip: await clientIp(), userAgent: await userAgent() });
    await setSessionCookie(r.token, r.user.kind);
    return { stage: r.stage, method: r.method ?? null };
  });
}

export async function GET() {
  const v = await currentViewer();
  if (!v) return NextResponse.json({ ok: true, data: null });
  return NextResponse.json({ ok: true, data: { kind: v.user.kind, email: v.user.email, name: v.user.name, verified: !!v.user.emailVerifiedAt } });
}
