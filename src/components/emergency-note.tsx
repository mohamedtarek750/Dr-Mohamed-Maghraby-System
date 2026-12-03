import { Siren } from "lucide-react";
import { L } from "@/lib/l";

/** Emergencies are not booked on the site: patients call or WhatsApp a dedicated number. */
export function EmergencyNote({ locale, number, compact }: { locale: string; number: string; compact?: boolean }) {
  if (!number) return null;
  const wa = `https://wa.me/2${number.replace(/^\+?2?/, "")}`;
  return (
    <div className={compact ? "text-sm" : "rounded-2xl border border-err/20 bg-err-soft p-4"}>
      <p className="flex items-center gap-2 font-bold text-err"><Siren size={18} aria-hidden />{L(locale, "حجز طوارئ؟", "Emergency appointment?")}</p>
      <p className="mt-1 text-ink-soft">{L(locale, "الطوارئ لا تُحجز من الموقع. اتصل أو راسلنا على واتساب على رقم الطوارئ:", "Emergencies are not booked on the site. Call or WhatsApp the emergency number:")}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <a href={`tel:${number}`} className="btn btn-secondary btn-sm" dir="ltr">{number}</a>
        <a href={wa} target="_blank" rel="noopener" className="btn btn-secondary btn-sm">WhatsApp</a>
      </div>
    </div>
  );
}
