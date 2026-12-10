export const STATUS: Record<string, [string, string, string]> = {
  pending_payment: ["في انتظار الدفع", "Waiting for payment", "bg-warn-soft text-warn"],
  awaiting_transfer: ["في انتظار التحويل", "Waiting for transfer", "bg-warn-soft text-warn"],
  under_review: ["التحويل قيد المراجعة", "Transfer under review", "bg-warn-soft text-warn"],
  confirmed: ["مؤكد", "Confirmed", "bg-ok-soft text-ok"],
  completed: ["تم", "Completed", "bg-paper text-ink-soft"],
  no_show: ["لم يحضر", "Did not come", "bg-warn-soft text-warn"],
  seen: ["تم الكشف", "Seen", "bg-ok-soft text-ok"],
  cancelled: ["ملغي", "Cancelled", "bg-line text-ink-soft"],
  expired: ["انتهت المهلة", "Expired", "bg-line text-ink-soft"],
  refund_pending: ["استرداد قيد المراجعة", "Refund pending", "bg-blush text-crimson"],
  refunded: ["تم الاسترداد", "Refunded", "bg-line text-ink-soft"],
  needs_resolution: ["مدفوع — يحتاج مراجعة", "Paid — needs resolution", "bg-err-soft text-err"],
};
export const CALL_STATUS: Record<string, [string, string]> = {
  not_called: ["لم يتم الاتصال", "Not called"],
  confirmed: ["أكد الحضور", "Confirmed"],
  no_answer: ["لا يرد", "No answer"],
  reschedule: ["طلب تغيير الموعد", "Asked to reschedule"],
  wont_come: ["لن يحضر", "Will not come"],
};
export const METHOD_NAMES: Record<string, [string, string]> = {
  instapay: ["إنستاباي", "InstaPay"], vodafone_cash: ["فودافون كاش", "Vodafone Cash"], cash: ["نقدي", "Cash"],
  bank_transfer: ["تحويل بنكي", "Bank transfer"], international_transfer: ["تحويل بنكي دولي", "International transfer"], other: ["أخرى", "Other"],
  mock: ["تجريبي", "Test"], paymob_card: ["بطاقة", "Card"], paymob_wallet: ["محفظة موبايل", "Mobile wallet"], paymob_apple_pay: ["Apple Pay", "Apple Pay"],
  paymob_google_pay: ["Google Pay", "Google Pay"], paymob_valu: ["ڤاليو", "valU"], paymob_kiosk: ["كشك", "Kiosk"],
};
export const methodName = (k: string, locale: string) => (METHOD_NAMES[k] ? METHOD_NAMES[k][locale === "en" ? 1 : 0] : k.replace(/^paymob_/, ""));
