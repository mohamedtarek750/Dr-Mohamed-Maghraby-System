import { NextResponse } from "next/server";
import { currentViewer } from "@/server/web/current";
import { patientBooking } from "@/server/services/views";

const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/[\\;,]/g, (m) => "\\" + m).replace(/\n/g, "\\n");

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await currentViewer();
  if (!v || !/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const row = await patientBooking(v.user.id, id);
  if (!row || row.b.status !== "confirmed") return new NextResponse("Not found", { status: 404 });
  const { b, s, br } = row;
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Dr Mohamed Maghraby//Booking//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${b.id}@maghraby`, `DTSTAMP:${icsDate(new Date())}`, `DTSTART:${icsDate(s.startsAt)}`, `DTEND:${icsDate(s.endsAt)}`,
    `SUMMARY:${esc(`Appointment / موعد — ${b.code}`)}`,
    `LOCATION:${esc(`${br.nameEn} — ${br.addressEn}`)}`,
    `DESCRIPTION:${esc(`Booking code: ${b.code}${br.mapUrl ? `\nMap: ${br.mapUrl}` : ""}`)}`,
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  return new NextResponse(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${b.code}.ics"`, "Cache-Control": "private, no-store" } });
}
