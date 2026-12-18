/**
 * The automatic e-mails the system sends to the clinic team, and who may receive each.
 * Every person switches their own on or off (users.email_prefs); a kind their permissions do not cover is never offered.
 * Sign-in codes, invitations and security notices are not listed: they always arrive.
 */
export type StaffEmailKind = "morning_digest" | "weekly_digest" | "monthly_report" | "weekly_backup" | "new_booking" | "schedule_move" | "online_no_time" | "phone_calls";

type Has = (permission: string) => boolean;
export const STAFF_EMAILS: {
  key: StaffEmailKind; ar: string; en: string; hintAr: string; hintEn: string;
  /** reports written for the owner: only owner accounts receive them */
  ownerOnly?: boolean;
  /** day-to-day alerts: staff whose permissions cover the work; an owner may switch them on (off by default) */
  needs?: (has: Has) => boolean;
}[] = [
  { key: "morning_digest", ownerOnly: true, ar: "ملخص الصباح", en: "Morning summary",
    hintAr: "صباح كل يوم عمل: عدد مرضى اليوم وأسماؤهم، وما سُجّل أمس من خصومات ومجاملات ومبالغ مرتجعة. لا يُرسَل في يوم بلا فترات عمل إلا إذا سُجّل شيء أمس.", hintEn: "Every working morning: today's patients, and yesterday's discounts, courtesy visits and money returned. Not sent on a day with no periods unless something was recorded the day before." },
  { key: "weekly_digest", ownerOnly: true, ar: "الملخص الأسبوعي", en: "Weekly summary",
    hintAr: "مرة كل أسبوع: الزيارات والغياب والدخل وتقييم التحسّن وحجوزات الأسبوع القادم. اليوم والساعة والمحتوى من «إعدادات العيادة». لا يُرسَل عن أسبوع خالٍ تمامًا.", hintEn: "Once a week: visits, absences, income, progress answers and next week's bookings. The day, hour and content are set under Clinic settings. Not sent for a week with nothing in it." },
  { key: "monthly_report", ownerOnly: true, ar: "التقرير الشهري", en: "Monthly report",
    hintAr: "أول كل شهر: عدد المرضى والإيرادات والمصاريف وصافي الربح للشهر الماضي. أو ضمن الملخص الأسبوعي إن اخترت ذلك من «إعدادات العيادة».", hintEn: "On the 1st: last month's patients, income, expenses and net profit. Or inside the weekly summary, if chosen under Clinic settings." },
  { key: "weekly_backup", ownerOnly: true, ar: "النسخة الاحتياطية الأسبوعية", en: "Weekly backup",
    hintAr: "كل أسبوع: ملف مضغوط محمي بكلمة سر فيه الحجوزات والمرضى والمدفوعات.", hintEn: "Every week: a password-protected file with bookings, patients and payments." },
  { key: "new_booking", needs: (has) => has("bookings.confirm_transfer"), ar: "حجز جديد من الموقع", en: "New booking from the site",
    hintAr: "عند كل حجز جديد من الموقع: مدفوع، أو ينتظر تأكيد التحويل، أو رُفع له إيصال. وعند دفع باقي مبلغ حجز مؤكد.", hintEn: "For each new site booking: paid, awaiting transfer confirmation, or a receipt was uploaded. Also when the rest of a confirmed booking's price is paid." },
  { key: "schedule_move", needs: (has) => has("bookings.confirm_transfer") || has("bookings.set_call_status"), ar: "نقل مرضى بسبب تغيير موعد فترة", en: "Patients moved by a schedule change",
    hintAr: "عند تغيير موعد فترة بها حجوزات: قائمة المرضى الذين نُقلوا للاتصال بهم.", hintEn: "When a period with bookings changes time: the list of patients moved, to call them." },
  { key: "online_no_time", needs: (has) => has("bookings.set_meeting_link"), ar: "استشارات أونلاين غدًا بلا ساعة", en: "Tomorrow's online consultations without a time",
    hintAr: "تنبيه قبل الموعد بيوم بالاستشارات التي لم تُحدَّد ساعتها بعد.", hintEn: "A reminder the day before of consultations that still have no time." },
  { key: "phone_calls", needs: (has) => has("bookings.set_meeting_link") && has("patients.view_contact"), ar: "مرضى سنتصل بهم هاتفيًا اليوم", en: "Patients to call by phone today",
    hintAr: "صباح يوم الاستشارة: المرضى الذين اختاروا مكالمة هاتفية وأرقامهم.", hintEn: "On the morning of the consultation: patients who chose a phone call, with their numbers." },
];

/** The kinds offered to one person and whether each is on (their own choice, else the default). */
export function emailChoices(prefs: Record<string, boolean> | null | undefined, isOwner: boolean, has: Has, quiet = false) {
  return STAFF_EMAILS.flatMap((k) => {
    // an owner holds every permission but does not do the front-desk work: those alerts start off for them
    const offered = k.ownerOnly ? isOwner : isOwner || !!k.needs?.(has);
    if (!offered) return [];
    // "quiet": someone who is on the team to look after the system, not to do the daily work (the developer)
    const standard = k.ownerOnly ? true : !isOwner && !quiet;
    return [{ ...k, standard, on: prefs?.[k.key] ?? standard }];
  });
}
export const wantsEmail = (kind: StaffEmailKind, prefs: Record<string, boolean> | null | undefined, isOwner: boolean, has: Has, quiet = false) =>
  emailChoices(prefs, isOwner, has, quiet).some((c) => c.key === kind && c.on);
