import { NextResponse } from "next/server";
import { currentViewer } from "@/server/web/current";
import { exportAccount } from "@/server/services/patients";
import { audit } from "@/server/lib/audit";

export async function GET() {
  const v = await currentViewer();
  if (!v || v.user.kind !== "patient") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const data = await exportAccount(v.user.id);
  await audit(v.user.id, "patient.data_exported", "user", v.user.id);
  return new NextResponse(JSON.stringify(data, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="my-data.json"', "Cache-Control": "no-store" } });
}
