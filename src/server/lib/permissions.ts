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
  ["bookings", "bookings.set_call_status", "تسجيل نتيجة مكالمة التأكيد", "Record the result of the confirmation call"],
  ["bookings", "bookings.edit_notes", "إضافة ملاحظات داخلية على الحجز", "Add internal notes to a booking"],
  ["bookings", "bookings.set_meeting_link", "تحديد رابط زووم للكشف الأونلاين", "Set the Zoom link of an online booking"],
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
  ["documents", "documents.delete", "حذف ملف مرفوع", "Delete an uploaded file"],
  ["payments", "payments.view", "رؤية المدفوعات وطرق الدفع", "See payments and their methods"],
  ["payments", "payments.record_manual", "تسجيل دفعة تمت خارج البوابة", "Record a payment received outside the gateway"],
  ["payments", "payments.override_amount", "تسجيل مبلغ مختلف عن السعر المعلن", "Record an amount different from the listed price"],
  ["payments", "payments.view_receipts", "فتح إيصالات التحويل المرفوعة", "Open uploaded transfer receipts"],
  ["payments", "payments.refund", "اعتماد وتنفيذ الاسترداد", "Approve and issue refunds"],
  ["reports", "reports.financial", "رؤية تقارير الإيرادات", "See revenue reports"],
  ["reports", "reports.operational", "رؤية تقارير الحجوزات والإشغال", "See booking and occupancy reports"],
  ["reports", "reports.export", "تصدير التقارير", "Export reports"],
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
    key: "booking_staff", nameAr: "موظفة الحجز", nameEn: "Booking staff", isOwner: false,
    perms: [
      "bookings.view", "bookings.view_occupancy", "bookings.create_manual", "bookings.confirm_transfer",
      "bookings.reschedule", "bookings.cancel", "bookings.edit_notes", "bookings.set_meeting_link",
      "patients.view", "patients.view_contact", "patients.create", "patients.edit", "documents.upload",
      "payments.view", "payments.record_manual", "payments.view_receipts", "schedule.view",
    ],
  },
  {
    key: "confirmation_staff", nameAr: "موظفة التأكيد", nameEn: "Confirmation staff", isOwner: false,
    perms: ["bookings.view", "bookings.view_occupancy", "bookings.set_call_status", "patients.view", "patients.view_contact", "schedule.view"],
  },
];
