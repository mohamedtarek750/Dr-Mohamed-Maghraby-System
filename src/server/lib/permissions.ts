export const PERMISSIONS = [
  // area, key, ar, en
  ["bookings", "bookings.view", "رؤية قائمة الحجوزات وتفاصيلها", "See the bookings list and details"],
  ["bookings", "bookings.view_occupancy", "رؤية عدد المقاعد المحجوزة في كل فترة", "See how many seats are taken in each period"],
  ["bookings", "bookings.create_manual", "إضافة حجز لمريض بدون بوابة الدفع", "Add a booking for a patient without the payment gateway"],
  ["bookings", "bookings.confirm_transfer", "تأكيد أو رفض حجز ينتظر تحويلًا يدويًا", "Confirm or reject a booking waiting for a manual transfer"],
  ["bookings", "bookings.reschedule", "نقل حجز قادم لموعد آخر", "Move a patient's upcoming booking"],
  ["bookings", "bookings.reschedule_past", "نقل حجز بدأت فترته بالفعل", "Move a booking whose period has already started"],
  ["bookings", "bookings.cancel", "إلغاء حجز", "Cancel a booking"],
  ["bookings", "bookings.overbook", "إضافة حجز يتجاوز سعة الفترة", "Add a booking beyond the period's capacity"],
  ["bookings", "bookings.complimentary", "تسجيل حجز مجاملة بدون مقابل", "Record a courtesy booking at no charge"],
  ["bookings", "bookings.set_call_status", "تسجيل نتيجة مكالمة التأكيد", "Record the result of the confirmation call"],
  ["bookings", "bookings.edit_notes", "إضافة ملاحظات داخلية على الحجز", "Add internal notes to a booking"],
  ["bookings", "bookings.set_meeting_link", "تحديد رابط زووم للكشف الأونلاين", "Set the Zoom link of an online booking"],
  ["bookings", "visits.mark_seen", "شاشة عيادة اليوم: تسجيل انتهاء كشف كل مريض", "Clinic-day screen: mark each patient as seen"],
  ["bookings", "bookings.export", "تصدير الحجوزات إلى ملف CSV", "Export bookings to CSV"],
  ["patients", "patients.view", "رؤية أسماء المرضى وتاريخ زياراتهم", "See patient names and visit history"],
  ["patients", "patients.view_contact", "رؤية أرقام الهواتف والبريد الإلكتروني", "See phone numbers and email addresses"],
  ["patients", "patients.create", "إنشاء ملف مريض", "Create a patient record"],
  ["patients", "patients.edit", "تعديل بيانات مريض", "Edit a patient's details"],
  ["patients", "patients.link_account", "ربط ملف أنشأه الموظفون بحساب مريض أو دمج ملفات مكررة", "Link a staff-created record to a patient's account, or merge duplicates"],
  ["patients", "patients.block", "منع مريض من الحجز أونلاين", "Block a patient from booking online"],
  ["patients", "patients.delete", "حذف مريض وبياناته", "Delete a patient and their data"],
  ["documents", "documents.view", "فتح الروشتات والملفات المرفوعة", "Open prescriptions and other uploaded files"],
  ["documents", "documents.upload", "رفع ملف إلى ملف المريض", "Upload a file to a patient's record"],
  ["documents", "forms.view", "قراءة استمارات الزيارة (التاريخ المرضي والأعراض)", "Read visit forms (medical history and symptoms)"],
  ["documents", "forms.fill", "ملء استمارة الزيارة مع المريض (لمن ليس له حساب)", "Fill the visit form with a patient (e.g. without an account)"],
  ["documents", "visits.private_note", "ملاحظة خاصة على الزيارة: يكتبها صاحبها ولا يراها أحد غيره", "A private note on a visit: written and read by its author only"],
  ["documents", "documents.delete", "حذف ملف مرفوع", "Delete an uploaded file"],
  ["payments", "payments.view", "رؤية المدفوعات وطرق الدفع", "See payments and their methods"],
  ["payments", "payments.record_manual", "تسجيل دفعة تمت خارج البوابة", "Record a payment received outside the gateway"],
  ["payments", "payments.override_amount", "تسجيل مبلغ مختلف عن السعر المعلن", "Record an amount different from the listed price"],
  ["payments", "payments.view_receipts", "فتح إيصالات التحويل المرفوعة", "Open uploaded transfer receipts"],
  ["payments", "payments.refund", "اعتماد وتنفيذ الاسترداد", "Approve and issue refunds"],
  ["reports", "reports.financial", "رؤية تقارير الإيرادات", "See revenue reports"],
  ["reports", "reports.operational", "رؤية تقارير الحجوزات والإشغال", "See booking and occupancy reports"],
  ["reports", "reports.export", "تصدير التقارير", "Export reports"],
  ["reports", "reports.profit", "رؤية الربح الشهري والسنوي", "See monthly and yearly profit"],
  ["reports", "reports.countries", "رؤية تحليل المرضى حسب البلد", "See patients by country"],
  ["reports", "expenses.manage", "إضافة المصاريف والمرتبات والموظفين", "Add expenses, salaries and employees"],
  ["patients", "patients.followup", "رؤية المرضى الذين لم يعودوا للمتابعة", "See patients who did not come back"],
  ["schedule", "schedule.view", "رؤية جدول المواعيد", "See the schedule"],
  ["schedule", "schedule.manage", "إضافة أو تعديل أو حذف الفترات وتحديد السعة", "Add, change or remove periods and set capacity"],
  ["schedule", "schedule.manage_exceptions", "إغلاق يوم أو إضافة فترة استثنائية", "Close a date or add a one-off period"],
  ["clinic", "branches.manage", "إضافة أو تعديل أو إيقاف فرع", "Add, edit or deactivate a branch"],
  ["clinic", "prices.manage", "تغيير الأسعار", "Change prices"],
  ["clinic", "payment_methods.manage", "تشغيل وإيقاف طرق الدفع وتعديل بيانات التحويل", "Switch payment methods on and off, edit transfer details"],
  ["clinic", "policies.manage", "تغيير قواعد الحجز المؤقت والنقل والإلغاء والاسترداد", "Change hold, reschedule, cancellation and refund rules"],
  ["clinic", "contact.manage", "تغيير أرقام التواصل ومواعيده", "Change contact numbers and hours"],
  ["clinic", "content.manage", "تعديل نصوص الموقع والأسئلة الشائعة والصفحات القانونية", "Edit website text, FAQ and legal pages"],
  ["admin", "users.view", "رؤية حسابات الموظفين", "See staff users"],
  ["admin", "users.manage", "إنشاء وتعديل وإيقاف حسابات الموظفين وإعادة ضبط التحقق بخطوتين", "Create, edit, deactivate staff users and reset their 2FA"],
  ["admin", "roles.manage", "إنشاء الأدوار وتغيير الصلاحيات", "Create roles and change permissions"],
  ["admin", "audit.view", "رؤية سجل العمليات", "See the audit log"],
  ["admin", "email_outbox.view", "رؤية الرسائل التي أرسلها النظام", "See emails the system sent"],
] as const;

export type Permission = (typeof PERMISSIONS)[number][1];
export const ALL_PERMISSIONS = PERMISSIONS.map((p) => p[1]) as Permission[];

export const AREA_NAMES: Record<string, [string, string]> = {
  bookings: ["الحجوزات", "Bookings"],
  patients: ["المرضى", "Patients"],
  documents: ["الملفات الطبية", "Documents"],
  payments: ["المدفوعات", "Payments"],
  reports: ["التقارير", "Reports"],
  schedule: ["المواعيد", "Schedule"],
  clinic: ["إعدادات العيادة", "Clinic"],
  admin: ["الإدارة", "Admin"],
};

export const DEFAULT_ROLES: { key: string; nameAr: string; nameEn: string; isOwner: boolean; perms: Permission[] }[] = [
  { key: "owner", nameAr: "المالك (الدكتور)", nameEn: "Owner (the doctor)", isOwner: true, perms: ALL_PERMISSIONS },
  {
    key: "booking_staff", nameAr: "المديرة", nameEn: "Manager", isOwner: false,
    perms: [
      "bookings.view", "bookings.view_occupancy", "bookings.create_manual", "bookings.confirm_transfer",
      "bookings.reschedule", "bookings.reschedule_past", "patients.link_account", "bookings.cancel", "bookings.edit_notes", "bookings.set_meeting_link", "bookings.set_call_status", "bookings.complimentary", "audit.view",
      "patients.view", "patients.view_contact", "patients.create", "patients.edit", "documents.upload",
      "payments.view", "payments.record_manual", "payments.view_receipts", "schedule.view", "schedule.manage", "schedule.manage_exceptions",
      "expenses.manage", "patients.followup", "forms.fill",
    ],
  },
  {
    // a second doctor: sees patients and their medical files and finishes visits; no money, settings or staff
    key: "doctor", nameAr: "دكتور / دكتورة", nameEn: "Doctor", isOwner: false,
    perms: [
      "bookings.view", "bookings.view_occupancy", "bookings.edit_notes", "visits.mark_seen",
      "patients.view", "patients.view_contact", "patients.edit", "patients.followup",
      "documents.view", "documents.upload", "forms.view", "forms.fill", "schedule.view", "visits.private_note",
    ],
  },
  {
    key: "confirmation_staff", nameAr: "موظفة التأكيد", nameEn: "Confirmation staff", isOwner: false,
    perms: ["bookings.view", "bookings.view_occupancy", "bookings.set_call_status", "patients.view", "patients.view_contact", "schedule.view"],
  },
  // the person who maintains the system: holds no permissions of their own (see FOLLOWS)
  { key: "developer", nameAr: "مطوّر النظام", nameEn: "System developer", isOwner: false, perms: [] },
];

/**
 * A role that always has exactly what another role has, read at the moment of use: the developer can do what the
 * manager can do today and nothing else. Its own permissions cannot be edited, and nobody holding it is given extras.
 */
export const FOLLOWS: Record<string, string> = { developer: "booking_staff" };
