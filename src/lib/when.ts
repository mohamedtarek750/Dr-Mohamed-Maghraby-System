import { fmtTime12 } from "@/server/lib/time";
import { L } from "./l";

/** Time label for a booking/session. Online consultations have no fixed hours: staff set the time later. */
export function whenLabel(locale: string, br: { isOnline: boolean }, s: { startTime: string; endTime: string }, b?: { appointmentTime?: string | null } | null) {
  if (br.isOnline) {
    return b?.appointmentTime ? `${fmtTime12(b.appointmentTime, locale)} ${L(locale, "(بتوقيت القاهرة)", "(Cairo time)")}` : L(locale, "الساعة تُحدد بالتنسيق مع العيادة", "Time to be arranged with the clinic");
  }
  return `${fmtTime12(s.startTime, locale)} – ${fmtTime12(s.endTime, locale)}`;
}
