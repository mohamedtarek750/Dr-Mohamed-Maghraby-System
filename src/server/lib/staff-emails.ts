/**
 * The automatic e-mails the system sends to the clinic team, and who may receive each.
 * Every person switches their own on or off (users.email_prefs); a kind their permissions do not cover is offered
 * only when the owner allowed it for that person (users.email_access).
 * Sign-in codes, invitations and security notices are not listed: they always arrive.
 */
export type StaffEmailKind = "morning_digest" | "weekly_digest" | "monthly_report" | "weekly_backup" | "new_booking" | "schedule_move" | "online_no_time" | "phone_calls"
  | "reception_booking" | "period_full" | "day_full" | "schedule_change" | "staff_added" | "income_low" | "lapsed_patients"
  | "day_end" | "abroad_online" | "waitlist_demand" | "transfer_waiting" | "money_exception" | "sensitive_change" | "period_quiet" | "patient_worse" | "patient_added";
/** How the doctor's e-mail page groups the kinds. */
export type StaffEmailGroup = "reports" | "bookings" | "team" | "watch";

type Has = (permission: string) => boolean;
export const STAFF_EMAILS: {
  key: StaffEmailKind; group: StaffEmailGroup; ar: string; en: string; hintAr: string; hintEn: string;
  /** an optional alert: nobody receives it until they switch it on */
  startsOff?: boolean;
  /** written for the owner: other staff are offered it only when the owner allows it for them */
  ownerOnly?: boolean;
  /** never handed to anyone else (a full copy of the clinic's data) */
  ownerKeeps?: boolean;
  /** day-to-day alerts: staff whose permissions cover the work; an owner may switch them on (off by default) */
  needs?: (has: Has) => boolean;
}[] = [
  { key: "morning_digest", group: "reports", ownerOnly: true, ar: "الملخص اليومي", en: "Daily summary",
    hintAr: "كل يوم عمل في الساعة التي تختارها: مرضى اليوم وأسماؤهم في رسالة واحدة، أو رسالة قبل كل فترة، أو الاثنان، مع ما سُجّل أمس من خصومات ومجاملات ومبالغ مرتجعة. لا يُرسَل في يوم بلا فترات عمل إلا إذا سُجّل شيء أمس.", hintEn: "Every working day at the hour you choose: the day's patients in one e-mail, an e-mail before each period, or both, with yesterday's discounts, courtesy visits and money returned. Not sent on a day with no periods unless something was recorded the day before." },
  { key: "weekly_digest", group: "reports", ownerOnly: true, ar: "الملخص الأسبوعي", en: "Weekly summary",
    hintAr: "مرة كل أسبوع في اليوم والساعة اللذين تختارهما: الزيارات والغياب والدخل والمقارنة بالأسبوع السابق وتقييم التحسّن وحجوزات الأسبوع القادم. لا يُرسَل عن أسبوع خالٍ تمامًا.", hintEn: "Once a week on the day and hour you choose: visits, absences, income, the comparison with the week before, progress answers and next week's bookings. Not sent for a week with nothing in it." },
  { key: "monthly_report", group: "reports", ownerOnly: true, ar: "التقرير الشهري", en: "Monthly report",
    hintAr: "أول كل شهر: عدد المرضى والإيرادات والمصاريف وصافي الربح للشهر الماضي، وكم زاد كلٌّ منها أو نقص عن الشهر الذي قبله. أو ضمن الملخص الأسبوعي إن اخترت ذلك.", hintEn: "On the 1st: last month's patients, income, expenses and net profit, and how each moved against the month before. Or inside the weekly summary, if you choose that." },
  { key: "weekly_backup", group: "reports", ownerOnly: true, ownerKeeps: true, ar: "النسخة الاحتياطية الأسبوعية", en: "Weekly backup",
    hintAr: "كل أسبوع: ملف مضغوط محمي بكلمة سر فيه الحجوزات والمرضى والمدفوعات.", hintEn: "Every week: a password-protected file with bookings, patients and payments." },
  { key: "day_end", group: "reports", ownerOnly: true, startsOff: true, ar: "تقرير نهاية اليوم", en: "End-of-day report",
    hintAr: "بعد انتهاء آخر فترة في اليوم: من حضر ومن غاب ومن لم تُسجَّل حالته، والعادي والمستعجل، وما استُلم من مال فعلًا في ذلك اليوم وما أُرجع.", hintEn: "After the day's last period ends: who came, who was absent and who was left unmarked, regular and urgent, and the money actually received and returned that day." },
  { key: "new_booking", group: "bookings", needs: (has) => has("bookings.confirm_transfer"), ar: "حجز جديد من الموقع", en: "New booking from the site",
    hintAr: "عند كل حجز جديد من الموقع: مدفوع، أو ينتظر تأكيد التحويل، أو رُفع له إيصال. وعند دفع باقي مبلغ حجز مؤكد.", hintEn: "For each new site booking: paid, awaiting transfer confirmation, or a receipt was uploaded. Also when the rest of a confirmed booking's price is paid." },
  { key: "schedule_move", group: "team", needs: (has) => has("bookings.confirm_transfer") || has("bookings.set_call_status"), ar: "نقل مرضى بسبب تغيير موعد فترة", en: "Patients moved by a schedule change",
    hintAr: "عند تغيير موعد فترة بها حجوزات: قائمة المرضى الذين نُقلوا للاتصال بهم.", hintEn: "When a period with bookings changes time: the list of patients moved, to call them." },
  { key: "online_no_time", group: "bookings", needs: (has) => has("bookings.set_meeting_link"), ar: "استشارات أونلاين غدًا بلا ساعة", en: "Tomorrow's online consultations without a time",
    hintAr: "تنبيه قبل الموعد بيوم بالاستشارات التي لم تُحدَّد ساعتها بعد.", hintEn: "A reminder the day before of consultations that still have no time." },
  { key: "phone_calls", group: "bookings", needs: (has) => has("bookings.set_meeting_link") && has("patients.view_contact"), ar: "مرضى سنتصل بهم هاتفيًا اليوم", en: "Patients to call by phone today",
    hintAr: "صباح يوم الاستشارة: المرضى الذين اختاروا مكالمة هاتفية وأرقامهم.", hintEn: "On the morning of the consultation: patients who chose a phone call, with their numbers." },
  { key: "reception_booking", group: "bookings", ownerOnly: true, startsOff: true, ar: "حجز سجّله الاستقبال", en: "Booking recorded by reception",
    hintAr: "عند كل حجز يسجّله أحد أفراد الفريق من لوحة التحكم، مع اسم من سجّله والمبلغ. مع «حجز جديد من الموقع» يصلك كل حجز.", hintEn: "For each booking a team member records from the dashboard, with who recorded it and the amount. Together with \"New booking from the site\" you hear about every booking." },
  { key: "period_full", group: "bookings", ownerOnly: true, startsOff: true, ar: "اكتمال فترة", en: "A period is full",
    hintAr: "حين تمتلئ كل أماكن فترة بحجوزات مؤكدة. مرة واحدة لكل فترة.", hintEn: "When every place in a period is taken by confirmed bookings. Once per period." },
  { key: "day_full", group: "bookings", ownerOnly: true, startsOff: true, ar: "اكتمال يوم", en: "A day is full",
    hintAr: "حين تمتلئ كل فترات يوم في فرع واحد. مرة واحدة لكل يوم.", hintEn: "When every period of a day at one branch is full. Once per day." },
  { key: "abroad_online", group: "bookings", ownerOnly: true, startsOff: true, ar: "مريض جديد من الخارج حجز استشارة أونلاين", en: "A new patient from abroad booked an online consultation",
    hintAr: "عند تأكيد أول حجز أونلاين لمريض يقيم خارج مصر: اسمه وبلد إقامته وجنسيته وموعده.", hintEn: "When the first online booking of a patient living outside Egypt is confirmed: their name, country of residence, nationality and date." },
  { key: "waitlist_demand", group: "bookings", ownerOnly: true, startsOff: true, ar: "مرضى ينتظرون مكانًا في فترة ممتلئة", en: "Patients waiting for a place in a full period",
    hintAr: "حين يصل عدد من طلبوا إبلاغهم عند توفر مكان في فترة واحدة إلى العدد الذي تحدده. مرة واحدة لكل فترة، لتقرر إن كنت تضيف فترة أو أماكن.", hintEn: "When the number of people who asked to be told of a free place in one period reaches the number you set. Once per period, so you can decide whether to add a period or places." },
  { key: "transfer_waiting", group: "bookings", ownerOnly: true, startsOff: true, ar: "تحويل ينتظر التأكيد منذ مدة", en: "A transfer waiting too long for confirmation",
    hintAr: "حين يرفع مريض إيصال تحويل ولا يراجعه أحد خلال المدة المحددة في «بيانات التحويل اليدوي». مرة واحدة لكل حجز.", hintEn: "When a patient uploads a transfer receipt and nobody reviews it within the time set under the manual transfer details. Once per booking." },
  { key: "schedule_change", group: "team", ownerOnly: true, startsOff: true, ar: "تغيير في المواعيد أو عدد الأماكن", en: "A change to the schedule or the places",
    hintAr: "حين يغيّر أحد غيرك موعد فترة أو عدد أماكنها، أو يدمج فترات، أو يضيف فترة أو يوقفها، أو يغلق يومًا: من فعل ذلك، وما كان، وما صار.", hintEn: "When someone other than you changes a period's time or places, merges periods, adds or stops a period, or closes a day: who did it, what it was and what it is now." },
  { key: "staff_added", group: "team", ownerOnly: true, startsOff: true, ar: "إضافة شخص إلى الفريق", en: "Someone added to the team",
    hintAr: "حين يدعو أحد غيرك موظفًا جديدًا إلى لوحة التحكم: اسمه وبريده ووظيفته ومن أضافه.", hintEn: "When someone other than you invites a new staff member: their name, address and job, and who added them." },
  { key: "patient_added", group: "team", ownerOnly: true, startsOff: true, ar: "إضافة مريض جديد", en: "A new patient added",
    hintAr: "حين ينشئ أحد غيرك ملف مريض جديد من لوحة التحكم: اسم المريض ومن أضافه. المرضى الذين يسجّلون بأنفسهم من الموقع لا تصل عنهم هذه الرسالة.", hintEn: "When someone other than you creates a new patient record from the dashboard: the patient's name and who added them. Not sent for patients who sign up on the site themselves." },
  { key: "money_exception", group: "team", ownerOnly: true, startsOff: true, ar: "خصم أو مجاملة أو مبلغ مرتجع", en: "A discount, a courtesy visit or money returned",
    hintAr: "فور أن يسجّل أحد غيرك حجزًا بأقل من سعره، أو زيارة مجاملة بلا مقابل، أو يردّ مبلغًا لمريض: من فعل ذلك، ولمن، وكم. الملخص اليومي يذكرها مجتمعة في صباح اليوم التالي.", hintEn: "As soon as someone other than you records a booking below its price, a courtesy visit, or returns money to a patient: who did it, for whom and how much. The daily summary lists them together the next morning." },
  { key: "sensitive_change", group: "team", ownerOnly: true, startsOff: true, ar: "تغييرات حساسة", en: "Sensitive changes",
    hintAr: "حين يغيّر أحد غيرك الأسعار، أو الصلاحيات والوظائف، أو طرق الدفع وبيانات التحويل، أو قواعد الحجز والإلغاء، أو ينزّل نسخة من البيانات.", hintEn: "When someone other than you changes prices, permissions and jobs, payment methods and transfer details, the booking and cancellation rules, or downloads a copy of the data." },
  { key: "income_low", group: "watch", ownerOnly: true, startsOff: true, ar: "دخل الأسبوع أقل من الحد", en: "Weekly income below the floor",
    hintAr: "مرة كل أسبوع في موعد الملخص الأسبوعي: إذا كان صافي ما استُلم في الأيام السبعة السابقة أقل من المبلغ الذي تحدده.", hintEn: "Once a week at the weekly summary's hour: if the net money received in the seven days before is below the amount you set." },
  { key: "lapsed_patients", group: "watch", ownerOnly: true, startsOff: true, ar: "مرضى انقطعوا عن الحضور", en: "Patients who stopped coming",
    hintAr: "مرة كل أسبوع في موعد الملخص الأسبوعي: من أكملوا هذا الأسبوع المدة التي تحددها بلا زيارة وبلا حجز قادم، بأسمائهم وتاريخ آخر زيارة.", hintEn: "Once a week at the weekly summary's hour: patients who this week reached the time you set without a visit and with no upcoming booking, by name with the date of their last visit." },
  { key: "period_quiet", group: "watch", ownerOnly: true, startsOff: true, ar: "فترة قريبة شبه فارغة", en: "A coming period that is almost empty",
    hintAr: "قبل الفترة بيوم تقريبًا: إذا كان عدد المرضى المؤكدين فيها أقل من العدد الذي تحدده، لتقرر إن كنت تدمجها مع فترة أخرى. لفترات العيادة فقط، لا الأونلاين.", hintEn: "About a day ahead: if a period has fewer confirmed patients than the number you set, so you can decide whether to merge it with another. Clinic periods only, not online." },
  { key: "patient_worse", group: "watch", ownerOnly: true, startsOff: true, ar: "مريض قال إنه أسوأ", en: "A patient said they feel worse",
    hintAr: "فور أن يجيب مريض قبل زيارة المتابعة بأن حالته أسوأ من الزيارة السابقة: اسمه وموعد زيارته. ما كتبه يبقى في ملفه ولا يُرسَل بالبريد.", hintEn: "As soon as a patient answers before a follow-up visit that they feel worse than at the visit before: their name and the visit date. What they wrote stays in their file and is not e-mailed." },
];

/** Kinds the owner may hand to one person: everything their job does not already offer them, except what the owner keeps. */
export function grantable(has: Has) {
  return STAFF_EMAILS.filter((k) => !k.ownerKeeps && !(!k.ownerOnly && k.needs?.(has)));
}

/** The kinds offered to one person and whether each is on (their own choice, else the default). */
export function emailChoices(prefs: Record<string, boolean> | null | undefined, isOwner: boolean, has: Has, quiet = false, allowed: readonly string[] | null = []) {
  return STAFF_EMAILS.flatMap((k) => {
    // an owner holds every permission but does not do the front-desk work: those alerts start off for them
    const byJob = k.ownerOnly ? isOwner : isOwner || !!k.needs?.(has);
    const byOwner = !byJob && !k.ownerKeeps && !!allowed?.includes(k.key);
    if (!byJob && !byOwner) return [];
    // "quiet": someone who is on the team to look after the system, not to do the daily work (the developer)
    // a kind the owner allowed is an offer: it stays off until the person switches it on
    const standard = byOwner || k.startsOff ? false : k.ownerOnly ? true : !isOwner && !quiet;
    return [{ ...k, standard, allowedByOwner: byOwner, on: prefs?.[k.key] ?? standard }];
  });
}
export const wantsEmail = (kind: StaffEmailKind, prefs: Record<string, boolean> | null | undefined, isOwner: boolean, has: Has, quiet = false, allowed: readonly string[] | null = []) =>
  emailChoices(prefs, isOwner, has, quiet, allowed).some((c) => c.key === kind && c.on);
