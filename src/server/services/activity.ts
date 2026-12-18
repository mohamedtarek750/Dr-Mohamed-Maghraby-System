import { QUESTIONS } from "@/content/questions";
import { and, desc, eq, gte, inArray, isNull, like, lt, notInArray, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "../db";
import { PERMISSIONS } from "../lib/permissions";
import { STAFF_EMAILS } from "../lib/staff-emails";
import { cairoToUtc, addDays } from "../lib/time";
import { methodName } from "@/lib/status";

/**
 * The activity log as people read it: every recorded action in plain words, with the name and e-mail of who did it and
 * what changed. The rows themselves are written by `audit()` at the moment of the action and are never edited.
 */
type T = [ar: string, en: string];
export const GROUPS: Record<string, { name: T; exact?: string[]; prefix?: string[] }> = {
  prices: { name: ["الأسعار والأماكن", "Prices and places"], exact: ["price.changed", "settings.onlineSeats_changed", "settings.branchPlaces_changed", "settings.onlinePricing_changed", "settings.onlineRules_changed", "payment_method.changed"] },
  schedule: { name: ["المواعيد والاستثناءات", "Schedule and exceptions"], prefix: ["schedule.", "branch."], exact: ["settings.online_cutoff", "settings.restCycle_changed"] },
  bookings: { name: ["الحجوزات", "Bookings"], prefix: ["booking."], exact: ["session.meeting_link", "bookings.exported"] },
  money: { name: ["المدفوعات والمصاريف", "Payments and expenses"], prefix: ["payment.", "refund.", "expense.", "recurring_expense.", "employee."], exact: ["report.financial_exported", "backup.downloaded"] },
  staff: { name: ["الموظفون والصلاحيات", "Staff and permissions"], prefix: ["user.", "permission.", "role."] },
  settings: { name: ["إعدادات العيادة والموقع", "Clinic and site settings"], prefix: ["settings."], exact: ["content.changed", "question.hidden", "question.shown"] },
  patients: { name: ["ملفات المرضى", "Patient records"], prefix: ["patient.", "document."] },
  access: { name: ["الدخول والحساب", "Sign-in and account"], prefix: ["auth.", "account."] },
};
/** Opening a page or a file changes nothing: recorded, but shown only when asked for. */
export const VIEWS = ["booking.viewed", "patient.file_opened", "document.opened", "receipt.opened", "visit_form.opened", "report.financial_viewed"];

const A: Record<string, T> = {
  "price.changed": ["تغيير سعر", "Price changed"],
  "payment_method.changed": ["تعديل طريقة دفع", "Payment method changed"],
  "settings.onlineSeats_changed": ["تعديل أماكن وأسعار الاستشارة الأونلاين", "Online places and prices changed"],
  "settings.branchPlaces_changed": ["تعديل عدد الأماكن في فترات فرع", "Places per period changed for a branch"],
  "settings.online_cutoff": ["تعديل ساعة إغلاق الحجز العادي الأونلاين", "Online same-day cut-off changed"],
  "settings.monthTarget_changed": ["تغيير هدف دخل الشهر", "Month income target changed"],
  "schedule.template_added": ["إضافة فترة أسبوعية", "Weekly period added"],
  "schedule.template_updated": ["تعديل فترة أسبوعية", "Weekly period changed"],
  "schedule.template_moved_with_bookings": ["تعديل فترة أسبوعية ونقل المحجوزين معها", "Weekly period changed and its bookings moved"],
  "schedule.template_deleted": ["حذف فترة أسبوعية", "Weekly period deleted"],
  "schedule.date_closed": ["إغلاق يوم", "Day closed"],
  "schedule.extra_period": ["إضافة فترة استثنائية ليوم واحد", "One-off period added"],
  "schedule.capacity_override": ["تغيير عدد الأماكن ليوم واحد", "Places changed for one day"],
  "schedule.exception_removed": ["حذف استثناء", "Exception removed"],
  "schedule.period_changed_for_day": ["تغيير موعد فترة ليوم واحد", "Period time changed for one day"],
  "schedule.periods_merged": ["دمج فترات في يوم واحد", "Periods merged for one day"],
  "schedule.rest_cycle_saved": ["تعديل نظام أسابيع الراحة", "Rest-week cycle changed"],
  "schedule.rest_week_moved": ["نقل أسبوع راحة", "Rest week moved"],
  "schedule.rest_week_skipped": ["إلغاء أسبوع راحة", "Rest week skipped"],
  "schedule.rest_week_unskipped": ["إرجاع أسبوع راحة", "Rest week restored"],
  "branch.created": ["إضافة فرع", "Branch added"], "branch.updated": ["تعديل بيانات فرع", "Branch details changed"],
  "branch.opened": ["تشغيل فرع", "Branch opened"], "branch.closed": ["إيقاف فرع", "Branch closed"],
  "booking.manual_created": ["إضافة حجز يدوي", "Manual booking added"],
  "booking.cancelled": ["إلغاء حجز", "Booking cancelled"],
  "booking.rescheduled": ["نقل موعد حجز", "Booking moved"],
  "booking.reschedule_past": ["نقل حجز مرّ موعده", "Past booking moved"],
  "booking.transfer_confirmed": ["تأكيد تحويل", "Transfer confirmed"],
  "booking.transfer_confirmed_no_seat": ["تأكيد تحويل بعد امتلاء الفترة", "Transfer confirmed after the period filled"],
  "booking.transfer_rejected": ["رفض تحويل", "Transfer rejected"],
  "booking.revived": ["إعادة تفعيل حجز انتهت مهلته", "Expired booking revived"],
  "booking.notes": ["تعديل الملاحظات الداخلية", "Internal notes edited"],
  "booking.meeting_link": ["تحديد رابط الاستشارة", "Meeting link set"],
  "booking.online_appointment": ["تحديد ساعة الاستشارة الأونلاين", "Online consultation time set"],
  "booking.patient_informed": ["تسجيل إبلاغ المريض بتغيير الموعد", "Patient told about a schedule change"],
  "booking.no_show": ["تسجيل «لم يحضر»", "Marked did not come"], "booking.no_show_undone": ["إلغاء علامة «لم يحضر»", "Did-not-come undone"],
  "booking.completed": ["تسجيل انتهاء الكشف", "Visit marked completed"], "booking.completed_undone": ["إلغاء علامة انتهاء الكشف", "Completed mark undone"], "booking.return_set": ["تحديد موعد العودة", "Return date set"], "booking.return_cleared": ["إلغاء موعد العودة", "Return date cleared"],
  "booking.call_status": ["تسجيل نتيجة مكالمة التأكيد", "Confirmation call result recorded"],
  "booking.difference_returned": ["تسجيل إرجاع فرق السعر", "Price difference returned"],
  "booking.progress_rated": ["تقييم المريض لتحسّنه", "Patient rated their progress"],
  "booking.questions_saved": ["أسئلة المريض قبل الزيارة", "Patient's questions before the visit"],
  "booking.viewed": ["فتح صفحة حجز", "Booking page opened"],
  "bookings.exported": ["تصدير الحجوزات إلى ملف", "Bookings exported"],
  "session.meeting_link": ["تحديد رابط موحّد لفترة أونلاين", "Meeting link set for a period"],
  "payment.recorded_manual": ["تسجيل دفعة يدوية", "Manual payment recorded"],
  "payment.amount_mismatch": ["بوابة الدفع: مبلغ لا يطابق الحجز", "Gateway: amount mismatch"],
  "payment.order_mismatch": ["بوابة الدفع: رقم طلب لا يطابق", "Gateway: order mismatch"],
  "payment.webhook_rejected": ["بوابة الدفع: إشعار مرفوض", "Gateway: notification rejected"],
  "refund.approved": ["اعتماد استرداد", "Refund approved"], "refund.sent": ["تسجيل إرسال استرداد", "Refund sent"],
  "refund.rejected": ["رفض استرداد", "Refund rejected"], "refund.returned_by_staff": ["تسجيل مبلغ أُرجع للمريض", "Money returned to a patient"],
  "expense.saved": ["تسجيل مصروف", "Expense saved"], "expense.deleted": ["حذف مصروف", "Expense deleted"],
  "recurring_expense.saved": ["تسجيل مصروف شهري ثابت", "Monthly expense saved"], "recurring_expense.deleted": ["حذف مصروف شهري ثابت", "Monthly expense deleted"],
  "employee.created": ["إضافة مرتب موظف", "Salary added"], "employee.updated": ["تعديل مرتب موظف", "Salary changed"], "employee.deleted": ["حذف مرتب موظف", "Salary deleted"],
  "report.financial_viewed": ["فتح صفحة المالية", "Finance page opened"], "report.financial_exported": ["تصدير التقرير المالي", "Finance report exported"],
  "backup.downloaded": ["تنزيل نسخة احتياطية", "Backup downloaded"],
  "user.invited": ["دعوة موظف جديد", "Staff member invited"], "user.updated": ["تعديل بيانات موظف", "Staff member changed"],
  "user.removed": ["حذف موظف من القائمة", "Staff member deleted from the list"],
  "user.password_reset": ["إنشاء كلمة مرور مؤقتة لموظف", "Temporary password created"], "user.2fa_reset": ["إعادة ضبط التحقق بخطوتين لموظف", "Two-step verification reset"],
  "permission.role_changed": ["تغيير صلاحية وظيفة", "Role permission changed"], "permission.user_override": ["صلاحية خاصة لموظف", "Personal permission set"],
  "role.created": ["إنشاء وظيفة", "Role created"], "role.deleted": ["حذف وظيفة", "Role deleted"],
  "content.changed": ["تعديل نص في الموقع", "Site text changed"],
  "question.hidden": ["إخفاء سؤال من «أسئلة وإجابات»", "Question taken off the site"],
  "question.shown": ["إظهار سؤال في «أسئلة وإجابات»", "Question put back on the site"],
  "patient.edited": ["تعديل بيانات مريض", "Patient details edited"], "patient.email_fixed": ["تصحيح بريد مريض", "Patient e-mail corrected"],
  "patient.blocked": ["منع مريض من الحجز أونلاين", "Patient blocked"], "patient.unblocked": ["السماح لمريض بالحجز أونلاين", "Patient unblocked"],
  "patient.deleted": ["حذف ملف مريض", "Patient record deleted"], "patient.linked": ["ربط ملف بحساب مريض", "Record linked to an account"],
  "patient.merged": ["دمج ملفي مريض", "Patient records merged"], "patient.removed_from_account": ["مريض حذف شخصًا من حسابه", "A patient removed a person from their account"],
  "document.filed_under_visit": ["مريض ربط روشتة بزيارة", "A patient filed a prescription under a visit"], "patient.transfer_strikes_reset": ["السماح لمريض بالتحويل اليدوي من جديد", "Manual transfer allowed again"],
  "patient.account_deleted": ["حذف حساب مريض", "Patient account deleted"], "patient.data_exported": ["تنزيل بيانات مريض", "Patient data exported"],
  "patient.file_opened": ["فتح ملف مريض", "Patient file opened"], "patient.files_downloaded": ["تنزيل ملفات مريض", "Patient files downloaded"],
  "document.opened": ["فتح ملف مرفوع", "Uploaded file opened"], "document.uploaded": ["رفع ملف", "File uploaded"], "document.deleted": ["حذف ملف مرفوع", "Uploaded file deleted"],
  "receipt.opened": ["فتح إيصال تحويل", "Transfer receipt opened"], "visit_form.opened": ["فتح استمارة زيارة", "Visit form opened"],
  "auth.signin": ["تسجيل دخول", "Signed in"], "auth.signin_failed": ["محاولة دخول فاشلة", "Failed sign-in"], "auth.signup": ["إنشاء حساب مريض", "Patient account created"],
  "auth.email_verified": ["تأكيد البريد", "E-mail verified"], "auth.invite_accepted": ["قبول دعوة واختيار كلمة المرور", "Invitation accepted"],
  "auth.password_changed": ["تغيير كلمة المرور", "Password changed"], "auth.password_reset": ["إعادة تعيين كلمة المرور", "Password reset"],
  "auth.signed_out_others": ["الخروج من الأجهزة الأخرى", "Signed out other devices"], "auth.unverified_discarded": ["حذف حساب لم يُؤكَّد بريده", "Unverified account discarded"],
  "account.email_changed": ["تغيير بريد الحساب", "Account e-mail changed"], "account.updated": ["تعديل بيانات الحساب", "Account details changed"],
  "account.email_choice": ["تغيير اختيار رسائل البريد", "E-mail choice changed"],
  "user.email_access": ["إتاحة رسالة بريد لموظف", "E-mail offered to a staff member"],
};
const SETTING: Record<string, T> = {
  policy: ["قواعد الحجز والنقل والإلغاء", "Booking, move and cancellation rules"], contact: ["بيانات التواصل ومواعيده", "Contact details"],
  transfer: ["بيانات التحويل اليدوي", "Manual transfer details"], identity: ["بيانات هوية الموقع", "Site identity"],
  clinicRules: ["قواعد العيادة", "Clinic rules"], monthlyReport: ["التقرير الشهري", "Monthly report"], weeklyDigest: ["الملخص الأسبوعي", "Weekly summary"], dailyDigest: ["الملخص اليومي", "Daily summary"], mailAlerts: ["حدود تنبيهات البريد", "E-mail alert limits"], restCycle: ["نظام أسابيع الراحة", "Rest-week cycle"],
};
const DAYS: T[] = [["الأحد", "Sunday"], ["الاثنين", "Monday"], ["الثلاثاء", "Tuesday"], ["الأربعاء", "Wednesday"], ["الخميس", "Thursday"], ["الجمعة", "Friday"], ["السبت", "Saturday"]];
const VT: Record<string, T> = { regular: ["كشف عادي", "regular visit"], urgent: ["كشف مستعجل", "urgent visit"], emergency: ["طوارئ", "emergency"] };
const CALL: Record<string, T> = { not_called: ["لم يتم الاتصال", "not called"], confirmed: ["أكد الحضور", "confirmed"], no_answer: ["لا يرد", "no answer"], reschedule: ["طلب تغيير الموعد", "asked to move"], wont_come: ["لن يحضر", "will not come"] };

export function groupOf(action: string) {
  // the specific groups first: "settings." is also the prefix of entries that belong to prices and schedule
  for (const [k, g] of Object.entries(GROUPS)) if (g.exact?.includes(action)) return k;
  for (const [k, g] of Object.entries(GROUPS)) if (g.prefix?.some((p) => action.startsWith(p))) return k;
  return "settings";
}
export function actionName(action: string, locale: string, data?: Record<string, unknown> | null) {
  const i = locale === "en" ? 1 : 0;
  if (action === "booking.complimentary") return data?.on === false ? ["إلغاء مجاملة (عودة للسعر العادي)", "Courtesy removed (back to the listed price)"][i] : ["تسجيل حجز مجاملة بدون مقابل", "Courtesy booking recorded (no charge)"][i];
  if (A[action]) return A[action][i];
  const m = /^settings\.(.+)_changed$/.exec(action);
  if (m) return `${["تعديل إعدادات", "Settings changed"][i]}: ${SETTING[m[1]]?.[i] ?? m[1]}`;
  return action;
}

type Row = typeof schema.auditLog.$inferSelect;
type Names = { branch: Map<string, T>; role: Map<string, T>; user: Map<string, string>; booking: Map<string, { code: string; patient: string }>; patient: Map<string, string>; refund: Map<string, string> };
const str = (v: unknown) => (v == null || v === "" ? "—" : String(v));

/** What changed, in one line. Only what the row itself recorded; nothing is guessed. */
function detail(r: Row, n: Names, locale: string): string {
  const i = locale === "en" ? 1 : 0, d = (r.data ?? {}) as Record<string, unknown>;
  const t = (ar: string, en: string) => (i ? en : ar);
  const branch = (id: unknown) => n.branch.get(String(id))?.[i] ?? "";
  const role = (id: unknown) => n.role.get(String(id))?.[i] ?? "";
  const egp = (v: unknown) => `${str(v)} ${t("جنيه", "EGP")}`;
  const perm = (k: unknown) => { const p = PERMISSIONS.find((x) => x[1] === k); return p ? p[i ? 3 : 2] : str(k); };
  switch (r.action) {
    case "price.changed": return `${branch(r.entityId)} · ${VT[String(d.visitType)]?.[i] ?? str(d.visitType)}: ${t("من", "from")} ${egp(d.from)} ${t("إلى", "to")} ${egp(d.to)}${d.offered === false ? t(" · غير معروض", " · not offered") : ""}`;
    case "settings.branchPlaces_changed": {
      const b = (d.before ?? {}) as Record<string, unknown>, a = (d.after ?? {}) as Record<string, unknown>;
      return `${branch(r.entityId)} · ${t("عادي", "regular")}: ${str(b.regular)} ← ${str(a.regular)} · ${t("مستعجل", "urgent")}: ${str(b.urgent)} ← ${str(a.urgent)}`.replace(/←/g, i ? "→" : "←");
    }
    case "settings.onlineSeats_changed": {
      const b = (d.before ?? {}) as { places?: unknown[]; prices?: Record<string, number> }, a = (d.after ?? {}) as { places?: unknown[]; prices?: Record<string, number> };
      const names: Record<string, T> = { egypt: ["داخل مصر", "in Egypt"], egyptianAbroad: ["مصري بالخارج", "Egyptian abroad"], foreignAbroad: ["أجنبي بالخارج", "foreigner abroad"], urgent: ["مستعجل", "urgent"] };
      const prices = Object.keys(a.prices ?? {}).filter((k) => b.prices?.[k] !== a.prices?.[k]).map((k) => `${names[k]?.[i] ?? k}: ${str(b.prices?.[k])} ${i ? "→" : "←"} ${str(a.prices?.[k])}`);
      const count = b.places && a.places && b.places.length !== a.places.length ? [`${t("عدد الأماكن", "places")}: ${b.places.length} ${i ? "→" : "←"} ${a.places.length}`] : [];
      const same = !count.length && !prices.length ? [t("تغيّر توزيع الأماكن أو قاعدة فتحها", "who takes each place, or its opening rule, changed")] : [];
      return [...count, ...prices, ...same].join(" · ");
    }
    case "schedule.date_closed": return `${branch(d.branchId)} · ${str(d.date)}${d.reason ? ` · ${String(d.reason)}` : ""}`;
    case "schedule.extra_period": return `${branch(d.branchId)} · ${str(d.date)} · ${str(d.startTime)}–${str(d.endTime)}`;
    case "schedule.capacity_override": return `${t("عادي", "regular")}: ${str(d.capacityRegular)} · ${t("مستعجل", "urgent")}: ${str(d.capacityUrgent)}`;
    case "schedule.exception_removed": return `${str(d.date)}`;
    case "schedule.template_added": case "schedule.template_deleted": return `${branch(d.branchId ?? r.entityId)} · ${DAYS[Number(d.weekday)]?.[i] ?? ""} · ${str(d.startTime)}–${str(d.endTime)}`;
    case "schedule.template_updated": case "schedule.template_moved_with_bookings": {
      const b = (d.before ?? {}) as Record<string, unknown>, a = (d.after ?? {}) as Record<string, unknown>;
      return `${branch(b.branchId)} · ${DAYS[Number(b.weekday)]?.[i] ?? ""} · ${str(b.startTime)}–${str(b.endTime)} ${i ? "→" : "←"} ${str(a.startTime)}–${str(a.endTime)}${a.active === false ? t(" · أُوقفت", " · switched off") : ""}`;
    }
    case "schedule.period_changed_for_day": case "schedule.periods_merged": return `${branch(r.entityId)} · ${str(d.date)}`;
    case "schedule.rest_week_moved": return `${str(d.from)} ${i ? "→" : "←"} ${str(d.to)}`;
    case "schedule.rest_week_skipped": case "schedule.rest_week_unskipped": return str(d.saturday);
    case "settings.online_cutoff": return str(d.time);
    case "branch.created": case "branch.updated": case "branch.opened": case "branch.closed": return branch(r.entityId);
    case "user.invited": return `${str(d.email)} · ${role(d.roleId)}`;
    case "user.removed": return `${str(d.name)} · ${str(d.email)}`;
    case "user.updated": {
      const parts = [d.name != null ? `${t("الاسم", "name")}: ${String(d.name)}` : "", d.email != null ? `${t("البريد", "e-mail")}: ${String(d.email)}` : "", d.roleId != null ? `${t("الوظيفة", "role")}: ${role(d.roleId)}` : "",
        d.active === false ? t("إيقاف الحساب", "deactivated") : d.active === true ? t("إعادة تفعيل الحساب", "reactivated") : ""].filter(Boolean);
      return [n.user.get(String(r.entityId)) ?? "", ...parts].filter(Boolean).join(" · ");
    }
    case "user.password_reset": case "user.2fa_reset": return n.user.get(String(r.entityId)) ?? "";
    case "permission.role_changed": return `${role(r.entityId)} · ${perm(d.permission)}: ${d.on ? t("مُنحت", "granted") : t("سُحبت", "removed")}`;
    case "permission.user_override": return `${n.user.get(String(r.entityId)) ?? ""} · ${perm(d.permission)}: ${d.mode === "grant" ? t("مُنحت", "granted") : d.mode === "revoke" ? t("مُنعت", "denied") : t("عادت لوضع الوظيفة", "back to the role's setting")}`;
    case "role.created": return str(i ? d.nameEn : d.nameAr);
    case "payment.recorded_manual": return `${egp(d.amount)} · ${methodName(String(d.method), locale)}`;
    case "booking.difference_returned": case "refund.returned_by_staff": return `${egp(d.amount)}${d.method ? ` · ${methodName(String(d.method), locale)}` : ""}`;
    case "refund.approved": return egp(d.amount);
    case "booking.cancelled": return d.reason ? String(d.reason) : "";
    case "booking.call_status": return CALL[String(d.status)]?.[i] ?? "";
    case "booking.online_appointment": return str(d.time);
    case "employee.created": return `${str(d.name)} · ${egp(d.salary)}`;
    case "employee.updated": return `${str(d.name)} · ${egp(d.from)} ${i ? "→" : "←"} ${egp(d.to)}`;
    case "employee.deleted": return `${str(d.name)} · ${egp(d.salary)}`;
    case "recurring_expense.saved": case "recurring_expense.deleted": return `${str(d.name)} · ${egp(d.amount)}`;
    case "expense.saved": return `${egp(d.amount)}${d.was != null && d.was !== d.amount ? ` (${t("كان", "was")} ${egp(d.was)})` : ""} · ${str(d.date)}`;
    case "expense.deleted": return `${egp(d.amount)} · ${str(d.date)}`;
    case "patient.email_fixed": return `${str(d.from)} ${i ? "→" : "←"} ${str(d.to)}`;
    case "content.changed": return str(r.entityId);
    case "question.hidden": case "question.shown": return QUESTIONS.find((q) => q.slug === r.entityId)?.ar.question ?? str(r.entityId);
    case "user.email_access": { const k = STAFF_EMAILS.find((x) => x.key === d.kind); return `${str(d.name) || str(d.email)} — ${k ? (i ? k.en : k.ar) : str(d.kind)}: ${d.on ? t("متاحة", "offered") : t("أُلغيت", "withdrawn")}`; }
    case "account.email_choice": { const k = STAFF_EMAILS.find((x) => x.key === d.kind); return `${k ? (i ? k.en : k.ar) : str(d.kind)}: ${d.on ? t("تشغيل", "on") : t("إيقاف", "off")}`; }
  }
  // other settings: the fields whose value changed, as they are stored
  if (/^settings\..+_changed$/.test(r.action) && d.before && d.after && typeof d.before === "object" && typeof d.after === "object") {
    const b = d.before as Record<string, unknown>, a = d.after as Record<string, unknown>;
    const flat = (v: unknown) => (typeof v === "object" && v !== null ? JSON.stringify(v) : str(v));
    return Object.keys(a).filter((k) => flat(a[k]) !== flat(b[k])).slice(0, 6).map((k) => `${k}: ${flat(b[k]).slice(0, 40)} ${i ? "→" : "←"} ${flat(a[k]).slice(0, 40)}`).join(" · ");
  }
  return "";
}

/** Names of the things the rows point at (branches, jobs, people, bookings, patients), fetched once. */
async function namesOf(list: Row[]): Promise<Names> {
  // names of the things the rows point at, fetched once
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const ids = (pick: (r: Row) => unknown[]) => [...new Set(list.flatMap(pick).map(String).filter((x) => uuid.test(x)))];
  const d = (r: Row) => (r.data ?? {}) as Record<string, unknown>;
  const branchIds = ids((r) => [r.entity === "branch" ? r.entityId : null, d(r).branchId, (d(r).before as Record<string, unknown> | undefined)?.branchId]);
  const roleIds = ids((r) => [r.entity === "role" ? r.entityId : null, d(r).roleId]);
  const userIds = ids((r) => [r.entity === "user" ? r.entityId : null]);
  const bookingIds = ids((r) => [r.entity === "booking" ? r.entityId : null]);
  const patientIds = ids((r) => [r.entity === "patient" ? r.entityId : null]);
  const refundIds = ids((r) => [r.entity === "refund" ? r.entityId : null]);
  const [br, ro, us, bk, pt, rf] = await Promise.all([
    branchIds.length ? db.select().from(schema.branches).where(inArray(schema.branches.id, branchIds)) : [],
    roleIds.length ? db.select().from(schema.roles).where(inArray(schema.roles.id, roleIds)) : [],
    userIds.length ? db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email }).from(schema.users).where(inArray(schema.users.id, userIds)) : [],
    bookingIds.length ? db.select({ id: schema.bookings.id, code: schema.bookings.code, patient: schema.patientProfiles.fullName }).from(schema.bookings).innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId)).where(inArray(schema.bookings.id, bookingIds)) : [],
    patientIds.length ? db.select({ id: schema.patientProfiles.id, name: schema.patientProfiles.fullName }).from(schema.patientProfiles).where(inArray(schema.patientProfiles.id, patientIds)) : [],
    refundIds.length ? db.select({ id: schema.refunds.id, bookingId: schema.refunds.bookingId }).from(schema.refunds).where(inArray(schema.refunds.id, refundIds)) : [],
  ]);
  const names: Names = {
    branch: new Map(br.map((x) => [x.id, [x.nameAr, x.nameEn]])), role: new Map(ro.map((x) => [x.id, [x.nameAr, x.nameEn]])),
    user: new Map(us.map((x) => [x.id, x.name ? `${x.name} (${x.email})` : x.email])), booking: new Map(bk.map((x) => [x.id, { code: x.code, patient: x.patient }])),
    patient: new Map(pt.map((x) => [x.id, x.name])), refund: new Map(rf.map((x) => [x.id, x.bookingId])),
  };
  return names;
}
/** One log entry in words, for an alert about it: what was done and the detail the activity log shows beside it. */
export async function describeEntry(entry: { action: string; entity?: string | null; entityId?: string | null; data?: Record<string, unknown> | null }, locale = "ar") {
  const row = { id: 0, actorId: null, action: entry.action, entity: entry.entity ?? null, entityId: entry.entityId ?? null, data: entry.data ?? null, createdAt: new Date() } as unknown as Row;
  return { action: actionName(entry.action, locale, entry.data), detail: detail(row, await namesOf([row]), locale) };
}

export type ActivityFilter = { who?: string; group?: string; from?: string; to?: string; views?: boolean; before?: number };
export const PAGE = 100;

export async function activity(f: ActivityFilter, locale: string) {
  const conds: (SQL | undefined)[] = [];
  if (f.who === "system") conds.push(isNull(schema.auditLog.actorId));
  else if (f.who === "patients") conds.push(eq(schema.users.kind, "patient"));
  else if (f.who && /^[0-9a-f-]{36}$/.test(f.who)) conds.push(eq(schema.auditLog.actorId, f.who));
  else conds.push(or(isNull(schema.auditLog.actorId), eq(schema.users.kind, "staff"))); // the clinic team (and the system itself)
  const g = f.group ? GROUPS[f.group] : undefined;
  if (g) {
    conds.push(or(...(g.exact?.length ? [inArray(schema.auditLog.action, g.exact)] : []), ...(g.prefix ?? []).map((p) => like(schema.auditLog.action, `${p}%`))));
    // entries filed under a more specific group stay there
    const elsewhere = Object.entries(GROUPS).filter(([k]) => k !== f.group).flatMap(([, x]) => x.exact ?? []).filter((a) => (g.prefix ?? []).some((p) => a.startsWith(p)));
    if (elsewhere.length) conds.push(notInArray(schema.auditLog.action, elsewhere));
  }
  if (!f.views) conds.push(notInArray(schema.auditLog.action, VIEWS));
  // sign-ins fill the list quickly: shown under their own group or with "everything"
  if (!f.views && f.group !== "access") conds.push(notInArray(schema.auditLog.action, ["auth.signin", "auth.signin_failed"]));
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (f.from && day.test(f.from)) conds.push(gte(schema.auditLog.createdAt, cairoToUtc(f.from, "00:00")));
  if (f.to && day.test(f.to)) conds.push(lt(schema.auditLog.createdAt, cairoToUtc(addDays(f.to, 1), "00:00")));
  if (f.before) conds.push(lt(schema.auditLog.id, f.before));
  const rows = await db.select({ a: schema.auditLog, name: schema.users.name, email: schema.users.email, kind: schema.users.kind, role: schema.roles.nameAr, roleEn: schema.roles.nameEn })
    .from(schema.auditLog).leftJoin(schema.users, eq(schema.users.id, schema.auditLog.actorId)).leftJoin(schema.roles, eq(schema.roles.id, schema.users.roleId))
    .where(and(...conds)).orderBy(desc(schema.auditLog.id)).limit(PAGE + 1);
  const page = rows.slice(0, PAGE);

  const names = await namesOf(page.map((x) => x.a));
  return {
    more: rows.length > PAGE ? page[page.length - 1].a.id : null,
    rows: page.map(({ a, name, email, kind, role, roleEn }) => {
      const bookingId = a.entity === "booking" ? a.entityId : a.entity === "refund" ? names.refund.get(String(a.entityId)) ?? null : null;
      const b = a.entity === "booking" ? names.booking.get(String(a.entityId)) : undefined;
      const about = b ? `${b.patient} · ${b.code}` : a.entity === "patient" ? names.patient.get(String(a.entityId)) ?? "" : "";
      return {
        id: a.id, at: a.createdAt, action: actionName(a.action, locale, a.data as Record<string, unknown> | null), group: groupOf(a.action), detail: detail(a, names, locale), about,
        href: bookingId ? `/dashboard/bookings/${bookingId}` : a.entity === "patient" && names.patient.has(String(a.entityId)) ? `/dashboard/patients/${a.entityId}` : null,
        who: a.actorId == null ? null : { name: name ?? "", email: email ?? "", patient: kind === "patient", role: kind === "staff" ? (locale === "en" ? roleEn : role) ?? "" : "" },
      };
    }),
  };
}

/** Everyone who ever held a staff account (also people since removed), for the "who" filter. */
export async function activityPeople() {
  return db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, removed: sql<boolean>`${schema.users.removedAt} is not null` })
    .from(schema.users).where(eq(schema.users.kind, "staff")).orderBy(schema.users.createdAt);
}
