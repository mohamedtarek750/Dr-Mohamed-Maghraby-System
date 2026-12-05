import { NextResponse } from "next/server";
import { currentViewer } from "@/server/web/current";
import { financeReport } from "@/server/services/admin";
import { audit } from "@/server/lib/audit";
import { cairoDate } from "@/server/lib/time";
import { csvCell } from "@/lib/csv";

export async function GET(req: Request) {
  const v = await currentViewer();
  if (!v || v.user.kind !== "staff" || !v.perms.has("reports.financial") || !v.perms.has("reports.export")) return new NextResponse("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const from = re.test(sp.get("from") || "") ? sp.get("from")! : cairoDate();
  const to = re.test(sp.get("to") || "") ? sp.get("to")! : cairoDate();
  const r = await financeReport(from, to);
  const lines = [["type", "processed_at", "amount", "currency", "method", "channel", "branch", "visit_type", "recorded_by", "reference"].join(",")];
  for (const x of r.rows) lines.push(["payment", x.p.processedAt?.toISOString(), x.p.amount, x.p.currency, x.p.method, x.p.channel, x.brEn, x.vt, x.p.channel === "manual" ? x.by : "gateway", x.p.reference].map(csvCell).join(","));
  // money sent back to patients appears as negative lines, so the file's total equals the on-screen net
  for (const f of r.refundRows) lines.push(["refund", f.sentAt?.toISOString(), -f.amount, "EGP", f.method ?? "", "refund", "", "", "", f.reference ?? ""].map(csvCell).join(","));
  lines.push(["total_net", "", r.total - r.refunds, "EGP", "", "", "", "", "", ""].map(csvCell).join(","));
  await audit(v.user.id, "report.financial_exported", "report", null, { from, to });
  return new NextResponse("﻿" + lines.join("\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="finance-${from}-${to}.csv"`, "Cache-Control": "no-store" } });
}
