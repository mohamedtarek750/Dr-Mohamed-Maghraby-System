import {
  pgTable, text, integer, boolean, timestamp, date, jsonb, uuid, primaryKey, uniqueIndex, index, customType, serial,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const ts = (n: string) => timestamp(n, { withTimezone: true });

/* ---------------- Access control ---------------- */
export const roles = pgTable("roles", {
  id: id(),
  key: text("key").notNull().unique(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  isOwner: boolean("is_owner").notNull().default(false),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: createdAt(),
});

export const permissions = pgTable("permissions", {
  key: text("key").primaryKey(),
  area: text("area").notNull(),
  descAr: text("desc_ar").notNull(),
  descEn: text("desc_en").notNull(),
  sort: integer("sort").notNull().default(0),
});

export const rolePermissions = pgTable("role_permissions", {
  roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
  permission: text("permission").notNull().references(() => permissions.key, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.roleId, t.permission] })]);

export const users = pgTable("users", {
  id: id(),
  kind: text("kind").notNull(), // patient | staff
  /** one address may hold a patient account and a staff account, never two of the same kind */
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  phone: text("phone"),
  passwordHash: text("password_hash"),
  roleId: uuid("role_id").references(() => roles.id),
  locale: text("locale").notNull().default("ar"),
  active: boolean("active").notNull().default(true),
  emailVerifiedAt: ts("email_verified_at"),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  initialPasswordHash: text("initial_password_hash"),
  totpSecret: text("totp_secret"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  emailOtp2fa: boolean("email_otp_2fa").notNull().default(false),
  twoFactorPrompted: boolean("two_factor_prompted").notNull().default(false),
  backupCodes: jsonb("backup_codes").$type<string[]>().notNull().default([]),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: ts("locked_until"),
  blocked: boolean("blocked").notNull().default(false),
  /** manual-transfer strikes are counted from this moment (set when staff re-allow transfers for the account) */
  transferResetAt: timestamp("transfer_reset_at", { withTimezone: true }),
  consentAt: ts("consent_at"),
  consentVersion: text("consent_version"),
  deletionRequestedAt: ts("deletion_requested_at"),
  inviteTokenHash: text("invite_token_hash"),
  inviteExpiresAt: ts("invite_expires_at"),
  /** staff taken off the staff list by the owner; the row stays so the activity log keeps their name and e-mail */
  removedAt: ts("removed_at"),
  /** automatic e-mails this staff member switched on or off themselves (kind → on); missing = the default */
  emailPrefs: jsonb("email_prefs").$type<Record<string, boolean>>().notNull().default({}),
  /** e-mail kinds the owner allowed this staff member to switch on, beyond what their job already offers */
  emailAccess: jsonb("email_access").$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("users_email_kind_uq").on(t.email, t.kind)]);

export const userPermissionOverrides = pgTable("user_permission_overrides", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  permission: text("permission").notNull().references(() => permissions.key, { onDelete: "cascade" }),
  granted: boolean("granted").notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.permission] })]);

export const authSessions = pgTable("auth_sessions", {
  id: text("id").primaryKey(), // sha256 of token
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  stage: text("stage").notNull().default("full"), // full | 2fa
  createdAt: createdAt(),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  expiresAt: ts("expires_at").notNull(),
  userAgent: text("user_agent"),
}, (t) => [index("auth_sessions_user_idx").on(t.userId)]);

export const verificationCodes = pgTable("verification_codes", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  purpose: text("purpose").notNull(), // verify_email | reset_password | login_2fa | change_email
  codeHash: text("code_hash").notNull(),
  payload: text("payload"),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: createdAt(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: ts("window_start").notNull(),
  count: integer("count").notNull().default(0),
});

/* ---------------- Patients ---------------- */
export const patientProfiles = pgTable("patient_profiles", {
  id: id(),
  fileNo: serial("file_no").notNull(),
  accountId: uuid("account_id").references(() => users.id, { onDelete: "set null" }),
  fullName: text("full_name").notNull(),
  age: integer("age"),
  /** when known, the age is worked out from it */
  birthDate: date("birth_date"),
  /** medicines the patient takes now, kept up to date by the patient */
  medications: text("medications"),
  phone: text("phone").notNull(),
  gender: text("gender"),
  notes: text("notes"),
  createdBy: uuid("created_by").references(() => users.id),
  anonymized: boolean("anonymized").notNull().default(false),
  /** the account holder took this person off their account; the clinic keeps the file and it is not offered for linking again */
  leftAccountAt: ts("left_account_at"),
  createdAt: createdAt(),
}, (t) => [index("patient_phone_idx").on(t.phone), index("patient_account_idx").on(t.accountId)]);

/* ---------------- Clinic ---------------- */
export const branches = pgTable("branches", {
  id: id(),
  slug: text("slug").notNull().unique(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  addressAr: text("address_ar").notNull().default(""),
  addressEn: text("address_en").notNull().default(""),
  landmarksAr: text("landmarks_ar").notNull().default(""),
  landmarksEn: text("landmarks_en").notNull().default(""),
  mapUrl: text("map_url"),
  isOnline: boolean("is_online").notNull().default(false),
  active: boolean("active").notNull().default(true),
  sort: integer("sort").notNull().default(0),
  createdAt: createdAt(),
});

export const visitTypes = pgTable("visit_types", {
  key: text("key").primaryKey(), // regular | urgent
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  sort: integer("sort").notNull().default(0),
});

export const branchPrices = pgTable("branch_prices", {
  branchId: uuid("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  visitType: text("visit_type").notNull().references(() => visitTypes.key),
  price: integer("price").notNull(), // EGP
  offered: boolean("offered").notNull().default(true),
}, (t) => [primaryKey({ columns: [t.branchId, t.visitType] })]);

export const scheduleTemplates = pgTable("schedule_templates", {
  id: id(),
  branchId: uuid("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  weekday: integer("weekday").notNull(), // 0=Sun .. 6=Sat
  startTime: text("start_time").notNull(), // HH:MM Cairo
  endTime: text("end_time").notNull(),
  capacityRegular: integer("capacity_regular").notNull(),
  capacityUrgent: integer("capacity_urgent").notNull(),
  defaultMeetingLink: text("default_meeting_link"),
  active: boolean("active").notNull().default(true),
  /** an edit "effective from" a date splits a weekly period: the old row ends the day before, the new one starts that day */
  validFrom: date("valid_from"),
  validTo: date("valid_to"),
  createdAt: createdAt(),
});

export const scheduleExceptions = pgTable("schedule_exceptions", {
  id: id(),
  branchId: uuid("branch_id").notNull().references(() => branches.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
  kind: text("kind").notNull(), // closed | extra | capacity | keep | removed
  /** kind "keep": on this date the weekly period `templateId` is left as it was (start/end/places below);
   *  kind "removed": on this date the weekly period `templateId` is not held (it was merged into another period) */
  templateId: uuid("template_id"),
  startTime: text("start_time"),
  endTime: text("end_time"),
  capacityRegular: integer("capacity_regular"),
  capacityUrgent: integer("capacity_urgent"),
  reason: text("reason"),
  createdAt: createdAt(),
});

export const sessions = pgTable("sessions", {
  id: id(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  date: date("date").notNull(), // Cairo date
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),
  capacityRegular: integer("capacity_regular").notNull(),
  capacityUrgent: integer("capacity_urgent").notNull(),
  templateId: uuid("template_id"),
  exceptionId: uuid("exception_id"),
  status: text("status").notNull().default("open"), // open | cancelled
  meetingLink: text("meeting_link"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("sessions_slot_uq").on(t.branchId, t.date, t.startTime),
  index("sessions_date_idx").on(t.date),
]);

/* ---------------- Bookings ---------------- */
export const bookings = pgTable("bookings", {
  id: id(),
  code: text("code").notNull().unique(),
  sessionId: uuid("session_id").notNull().references(() => sessions.id),
  visitType: text("visit_type").notNull().references(() => visitTypes.key),
  patientId: uuid("patient_id").notNull().references(() => patientProfiles.id),
  accountId: uuid("account_id").references(() => users.id, { onDelete: "set null" }),
  status: text("status").notNull(), // pending_payment | awaiting_transfer | confirmed | cancelled | expired | refund_pending | refunded | needs_resolution
  holdExpiresAt: ts("hold_expires_at"),
  holdKind: text("hold_kind"), // online | transfer | kiosk
  price: integer("price").notNull(),
  amountPaid: integer("amount_paid").notNull().default(0),
  currency: text("currency").notNull().default("EGP"),
  source: text("source").notNull(), // online | staff
  isFollowUp: boolean("is_follow_up").notNull().default(false),
  rescheduleCount: integer("reschedule_count").notNull().default(0),
  callStatus: text("call_status").notNull().default("not_called"),
  deviceId: text("device_id"),
  holdIp: text("hold_ip"),
  noShowAt: timestamp("no_show_at", { withTimezone: true }),
  /** the doctor finished seeing this patient (marked from the clinic-day screen) */
  seenAt: timestamp("seen_at", { withTimezone: true }),
  seenBy: uuid("seen_by"),
  /** when the doctor wants this patient back (set at the visit); feeds the "time to come back" list */
  returnBy: date("return_by"),
  returnSetBy: uuid("return_set_by"),
  callNote: text("call_note"),
  internalNotes: text("internal_notes"),
  meetingLink: text("meeting_link"),
  appointmentTime: text("appointment_time"), // HH:MM Cairo, set by staff for online consultations
  callByPhone: boolean("call_by_phone").notNull().default(false), // online consultation done as a phone call instead of a video link
  residenceCountry: text("residence_country"), // ISO-3166 alpha-2, online consultations
  nationality: text("nationality"), // ISO-3166 alpha-2, online consultations
  passportDocId: uuid("passport_doc_id"),
  overbooked: boolean("overbooked").notNull().default(false),
  /** a courtesy visit: confirmed at no charge, with no payment recorded, so it never counts as income */
  complimentary: boolean("complimentary").notNull().default(false),
  /** online: which group of places this booking takes (egyptian | resident | abroad | foreign | urgent) */
  seatCategory: text("seat_category"),
  pendingSeatCategory: text("pending_seat_category"),
  /** the patient's own rating after the visit: how much better they feel than at the visit before (0–10) */
  progressRating: integer("progress_rating"),
  progressNote: text("progress_note"),
  progressAt: ts("progress_at"),
  /** questions the patient wants to ask the doctor at this visit */
  patientQuestions: text("patient_questions"),
  // pending reschedule with a price difference
  pendingSessionId: uuid("pending_session_id"),
  pendingVisitType: text("pending_visit_type"),
  pendingHoldExpiresAt: ts("pending_hold_expires_at"),
  pendingPrice: integer("pending_price"),
  cancelReason: text("cancel_reason"),
  cancelledBy: text("cancelled_by"), // patient | staff | clinic
  /** the clinic changed this period's time: one free move or a full-refund cancel by the patient, until this moment */
  freeChangeUntil: ts("free_change_until"),
  /** manual transfer: the patient must send the receipt and the transaction reference by this moment */
  receiptDueAt: ts("receipt_due_at"),
  /** when the patient sent the receipt and the transaction reference */
  receiptAt: ts("receipt_at"),
  transferRef: text("transfer_ref"),
  consents: jsonb("consents").$type<Record<string, string>>(),
  createdBy: uuid("created_by").references(() => users.id),
  confirmedAt: ts("confirmed_at"),
  createdAt: createdAt(),
}, (t) => [
  index("bookings_session_idx").on(t.sessionId),
  index("bookings_account_idx").on(t.accountId),
  index("bookings_patient_idx").on(t.patientId),
  index("bookings_status_idx").on(t.status),
]);

export const bookingEvents = pgTable("booking_events", {
  id: serial("id").primaryKey(),
  bookingId: uuid("booking_id").notNull().references(() => bookings.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status"),
  data: jsonb("data").$type<Record<string, unknown>>(),
  actorId: uuid("actor_id"),
  createdAt: createdAt(),
}, (t) => [index("booking_events_booking_idx").on(t.bookingId)]);

/* ---------------- Payments ---------------- */
export const paymentMethods = pgTable("payment_methods", {
  key: text("key").primaryKey(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  channel: text("channel").notNull(), // gateway | manual
  group: text("group").notNull(), // card | wallet | bnpl | kiosk | manual ...
  enabled: boolean("enabled").notNull().default(false),
  instant: boolean("instant").notNull().default(true),
  integrationEnv: text("integration_env"), // env var name with Paymob integration id
  onlineOnly: boolean("online_only").notNull().default(false),
  instructionsAr: text("instructions_ar"),
  instructionsEn: text("instructions_en"),
  sort: integer("sort").notNull().default(0),
});

export const payments = pgTable("payments", {
  id: id(),
  bookingId: uuid("booking_id").notNull().references(() => bookings.id),
  purpose: text("purpose").notNull().default("booking"), // booking | difference | balance (the rest of a confirmed booking's price)
  provider: text("provider").notNull(), // mock | paymob | manual
  channel: text("channel").notNull(), // gateway | manual
  method: text("method").notNull(),
  amount: integer("amount").notNull(),
  currency: text("currency").notNull().default("EGP"),
  status: text("status").notNull(), // pending | succeeded | failed
  providerRef: text("provider_ref"),
  providerTxnId: text("provider_txn_id"),
  reference: text("reference"),
  receiptFileId: uuid("receipt_file_id"),
  recordedBy: uuid("recorded_by").references(() => users.id),
  processedAt: ts("processed_at"),
  raw: jsonb("raw"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("payments_txn_uq").on(t.provider, t.providerTxnId), index("payments_booking_idx").on(t.bookingId), index("payments_processed_idx").on(t.processedAt)]);

export const refunds = pgTable("refunds", {
  id: id(),
  bookingId: uuid("booking_id").notNull().references(() => bookings.id),
  paymentId: uuid("payment_id").references(() => payments.id),
  amount: integer("amount").notNull(),
  status: text("status").notNull().default("requested"), // requested | approved | sent | rejected
  reason: text("reason"),
  method: text("method"),
  reference: text("reference"),
  providerRef: text("provider_ref"),
  approvedBy: uuid("approved_by").references(() => users.id),
  approvedAt: ts("approved_at"),
  sentAt: ts("sent_at"),
  createdAt: createdAt(),
}, (t) => [index("refunds_booking_idx").on(t.bookingId)]);

/* ---------------- Files ---------------- */
export const files = pgTable("files", {
  id: id(),
  storage: text("storage").notNull(), // db | blob
  blobPathname: text("blob_pathname"),
  data: bytea("data"),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  createdAt: createdAt(),
});

export const documents = pgTable("documents", {
  id: id(),
  patientId: uuid("patient_id").notNull().references(() => patientProfiles.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id").references(() => bookings.id, { onDelete: "set null" }),
  fileId: uuid("file_id").notNull().references(() => files.id),
  docType: text("doc_type").notNull(), // prescription | lab | scan | other | receipt
  title: text("title"),
  uploadedBy: uuid("uploaded_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("documents_patient_idx").on(t.patientId), index("documents_file_idx").on(t.fileId)]);

/* ---------------- Visit forms (the doctor's first-visit and follow-up questionnaires) ---------------- */
export const visitForms = pgTable("visit_forms", {
  id: id(),
  bookingId: uuid("booking_id").notNull().references(() => bookings.id, { onDelete: "cascade" }),
  patientId: uuid("patient_id").notNull().references(() => patientProfiles.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // intake | followup
  answers: jsonb("answers").$type<Record<string, string | string[] | number | null>>().notNull().default({}),
  status: text("status").notNull().default("draft"), // draft | submitted
  flagged: boolean("flagged").notNull().default(false), // an answer the doctor should see first
  filledBy: uuid("filled_by"),
  byStaff: boolean("by_staff").notNull().default(false),
  submittedAt: ts("submitted_at"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("visit_forms_booking_uq").on(t.bookingId), index("visit_forms_patient_idx").on(t.patientId)]);

/* ---------------- Settings & content ---------------- */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const contentBlocks = pgTable("content_blocks", {
  key: text("key").primaryKey(), // e.g. home.hero, about, faq, legal.privacy
  ar: text("ar").notNull().default(""),
  en: text("en").notNull().default(""),
  version: integer("version").notNull().default(1),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const emailOutbox = pgTable("email_outbox", {
  id: id(),
  to: text("to").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  provider: text("provider").notNull(),
  status: text("status").notNull(), // logged | sent | failed
  error: text("error"),
  attempts: integer("attempts").notNull().default(1),
  createdAt: createdAt(),
}, (t) => [index("email_outbox_created_idx").on(t.createdAt)]);

/** What the clinic told a patient about a booking, kept in their account (the same message also goes out by e-mail). */
export const patientNotices = pgTable("patient_notices", {
  id: id(),
  accountId: uuid("account_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id").references(() => bookings.id, { onDelete: "set null" }),
  kind: text("kind").notNull(), // the kinds of notifyBooking: confirmed | cancelled | rescheduled | ...
  titleAr: text("title_ar").notNull(),
  titleEn: text("title_en").notNull(),
  textAr: text("text_ar").notNull(),
  textEn: text("text_en").notNull(),
  seenAt: ts("seen_at"),
  createdAt: createdAt(),
}, (t) => [index("patient_notices_account_idx").on(t.accountId, t.createdAt)]);

/**
 * A private note a doctor keeps about one visit, shown back to the same person at the patient's next visit.
 * Read and written by its author only: no other account (owner included) and no patient ever sees it.
 * The text is stored encrypted (see sealPrivate), so a copy of the database alone does not reveal it.
 */
export const visitNotes = pgTable("visit_notes", {
  id: id(),
  bookingId: uuid("booking_id").notNull().references(() => bookings.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("visit_notes_booking_author_uq").on(t.bookingId, t.authorId), index("visit_notes_author_idx").on(t.authorId)]);

export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  actorId: uuid("actor_id"),
  action: text("action").notNull(),
  entity: text("entity"),
  entityId: text("entity_id"),
  data: jsonb("data"),
  createdAt: createdAt(),
}, (t) => [index("audit_created_idx").on(t.createdAt)]);

export const staffAlerts = pgTable("staff_alerts", {
  id: id(),
  kind: text("kind").notNull(),
  bookingId: uuid("booking_id"),
  message: text("message").notNull(),
  resolvedAt: ts("resolved_at"),
  createdAt: createdAt(),
});

/** "Must inform": a booking a schedule change touched, kept on the calls screen until someone says the patient knows. */
export const scheduleNotices = pgTable("schedule_notices", {
  id: id(),
  bookingId: uuid("booking_id").notNull().references(() => bookings.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // time_changed | moved | cancelled
  before: jsonb("before").$type<NoticeSlot>().notNull(),
  after: jsonb("after").$type<NoticeSlot | null>(),
  informedAt: ts("informed_at"),
  informedBy: uuid("informed_by"),
  createdAt: createdAt(),
}, (t) => [index("schedule_notices_booking_idx").on(t.bookingId), index("schedule_notices_open_idx").on(t.informedAt)]);
export type NoticeSlot = { date: string; startTime: string; endTime: string; branchAr: string; branchEn: string };

/* ---------------- Expenses & payroll ---------------- */
export const employees = pgTable("employees", {
  id: id(),
  name: text("name").notNull(),
  title: text("title").notNull().default(""),
  monthlySalary: integer("monthly_salary").notNull(),
  amountHistory: jsonb("amount_history").$type<{ from: string; amount: number }[]>().notNull().default([]), // earlier salaries, by first month
  startMonth: text("start_month").notNull(), // YYYY-MM
  endMonth: text("end_month"), // YYYY-MM, last paid month
  createdBy: uuid("created_by"),
  createdAt: createdAt(),
});

export const recurringExpenses = pgTable("recurring_expenses", {
  id: id(),
  name: text("name").notNull(),
  category: text("category").notNull(), // rent | installment | other
  monthlyAmount: integer("monthly_amount").notNull(),
  amountHistory: jsonb("amount_history").$type<{ from: string; amount: number }[]>().notNull().default([]),
  startMonth: text("start_month").notNull(),
  endMonth: text("end_month"),
  createdBy: uuid("created_by"),
  createdAt: createdAt(),
});

export const expenses = pgTable("expenses", {
  id: id(),
  date: date("date").notNull(),
  category: text("category").notNull(), // supplies | bills | maintenance | marketing | other
  amount: integer("amount").notNull(),
  note: text("note"),
  createdBy: uuid("created_by"),
  createdAt: createdAt(),
});

/* ---------------- Waiting list for full periods ---------------- */
export const waitlist = pgTable("waitlist", {
  id: id(),
  sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  userId: uuid("user_id"),
  residenceCountry: text("residence_country"), // online: who is waiting decides which freed place suits them
  nationality: text("nationality"),
  notifiedAt: ts("notified_at"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("waitlist_session_email_uq").on(t.sessionId, t.email)]);
