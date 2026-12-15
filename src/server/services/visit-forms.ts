import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { fail } from "../lib/errors";
import { audit } from "../lib/audit";
import { isFollowUpVisit } from "./bookings";
import { FORMS, cleanAnswers, flagsOf, formKindFor, type Answers, type FormKind } from "@/lib/visit-forms";

type Who = { kind: "patient"; userId: string } | { kind: "staff"; id: string; perms: Set<string> };
export type VisitForm = typeof schema.visitForms.$inferSelect;

/** Bookings a form can be filled for: kept or about to be paid. */
const OPEN = ["confirmed", "awaiting_transfer", "pending_payment"];

async function load(bookingId: string) {
  const [row] = await db.select({ b: schema.bookings, s: schema.sessions, p: schema.patientProfiles }).from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(eq(schema.bookings.id, bookingId));
  if (!row) fail("not_found", 404);
  return row!;
}
const ownsBooking = (userId: string, r: Awaited<ReturnType<typeof load>>) => r.b.accountId === userId || r.p.accountId === userId;

/** A form already started keeps its kind; otherwise it follows the patient's real history (see isFollowUpVisit). */
async function kindOf(b: { id: string; isFollowUp: boolean }, saved?: { kind: string } | null): Promise<FormKind> {
  if (saved) return saved.kind as FormKind;
  return formKindFor({ isFollowUp: b.isFollowUp || (await isFollowUpVisit(b.id)) });
}

/** The visit before this one (for the follow-up form header). */
async function lastVisitBefore(patientId: string, startsAt: Date) {
  const [r] = (await db.execute(sql`select s.date from bookings b join sessions s on s.id = b.session_id
    where b.patient_id = ${patientId} and b.status = 'confirmed' and b.no_show_at is null and s.starts_at < ${startsAt.toISOString()}::timestamptz
    order by s.starts_at desc limit 1`)) as unknown as { date: string }[];
  return r?.date ?? null;
}

/** Everything a form page needs: which form, what is saved, what to start with, and whether it can still be changed. */
export async function formFor(who: Who, bookingId: string) {
  const r = await load(bookingId);
  if (who.kind === "patient" ? !ownsBooking(who.userId, r) : !(who.perms.has("forms.fill") || who.perms.has("forms.view"))) fail("forbidden", 403);
  const [saved] = await db.select().from(schema.visitForms).where(eq(schema.visitForms.bookingId, bookingId));
  const kind = await kindOf(r.b, saved);
  if (saved && who.kind === "staff") await audit(who.id, "visit_form.opened", "booking", bookingId, { patientId: r.p.id });
  const start: Answers = { fullName: r.p.fullName, age: r.p.age, gender: r.p.gender, phone: r.p.phone };
  // staff who may fill a form but not read medical answers (e.g. booking staff) see none: no saved answers, no earlier history
  const blind = who.kind === "staff" && !who.perms.has("forms.view");
  // a new first-visit form starts from the patient's earlier one, so nothing is typed twice
  if (kind === "intake" && !saved && !blind) {
    const [prev] = await db.select().from(schema.visitForms).where(and(eq(schema.visitForms.patientId, r.p.id), eq(schema.visitForms.kind, "intake"))).orderBy(desc(schema.visitForms.updatedAt)).limit(1);
    // only what rarely changes (personal details, medical history, habits); the reason and symptoms are asked fresh
    if (prev) for (const sec of FORMS.intake.sections.filter((x) => ["personal", "general", "habits"].includes(x.key)))
      for (const fd of sec.fields) for (const k of [fd.key, `${fd.key}_detail`]) if (prev.answers[k] != null) start[k] = prev.answers[k];
  }
  const editable = who.kind === "staff" ? who.perms.has("forms.fill") && !(blind && saved?.status === "submitted") : OPEN.includes(r.b.status) && r.s.startsAt > new Date();
  return {
    kind, booking: { id: r.b.id, code: r.b.code, date: r.s.date, startsAt: r.s.startsAt, status: r.b.status },
    patient: { id: r.p.id, name: r.p.fullName }, saved: saved ? (blind ? { ...saved, answers: {} } : saved) : null, answers: blind ? start : (saved?.answers as Answers) ?? start,
    lastVisit: kind === "followup" ? await lastVisitBefore(r.p.id, r.s.startsAt) : null, editable,
  };
}

/** Save the form (as a draft, or sent to the doctor). Patients until the visit starts; staff with permission at any time. */
export async function saveForm(who: Who, bookingId: string, raw: unknown, submit: boolean) {
  const r = await load(bookingId);
  if (who.kind === "patient") {
    if (!ownsBooking(who.userId, r)) fail("forbidden", 403);
    if (!OPEN.includes(r.b.status)) fail("invalid_status");
    if (r.s.startsAt <= new Date()) fail("form_closed");
  } else if (!who.perms.has("forms.fill")) fail("forbidden", 403);
  const [prior] = await db.select({ kind: schema.visitForms.kind }).from(schema.visitForms).where(eq(schema.visitForms.bookingId, bookingId));
  const kind = await kindOf(r.b, prior);
  const { answers, missing } = cleanAnswers(kind, raw, submit);
  if (missing.length) fail("form_incomplete", 400, { missing });
  const [old] = await db.select().from(schema.visitForms).where(eq(schema.visitForms.bookingId, bookingId));
  // without "forms.view" staff may start a form, never replace answers already sent to the doctor
  if (who.kind === "staff" && !who.perms.has("forms.view") && old?.status === "submitted") fail("forbidden", 403);
  const status = submit || old?.status === "submitted" ? "submitted" : "draft";
  const values = {
    bookingId, patientId: r.p.id, kind, answers, status, flagged: flagsOf(kind, answers).length > 0,
    filledBy: who.kind === "patient" ? who.userId : who.id, byStaff: who.kind === "staff",
    submittedAt: status === "submitted" ? old?.submittedAt ?? new Date() : null, updatedAt: new Date(),
  };
  await db.insert(schema.visitForms).values(values).onConflictDoUpdate({ target: schema.visitForms.bookingId, set: values });
  await audit(who.kind === "patient" ? who.userId : who.id, submit ? "visit_form.submitted" : "visit_form.saved", "booking", bookingId, { kind, byStaff: who.kind === "staff" });
  return { status };
}

/** For lists (clinic day, booking pages): which bookings have a form, and whether something needs the doctor's eye. */
export async function formStates(bookingIds: string[]) {
  if (!bookingIds.length) return new Map<string, { status: string; flagged: boolean }>();
  const rows = await db.select({ bookingId: schema.visitForms.bookingId, status: schema.visitForms.status, flagged: schema.visitForms.flagged })
    .from(schema.visitForms).where(inArray(schema.visitForms.bookingId, bookingIds));
  return new Map(rows.map((r) => [r.bookingId, { status: r.status, flagged: r.flagged }]));
}

/** All forms of one patient, newest visit first (the doctor's history view). */
export async function formsOfPatient(patientId: string) {
  return db.select({ f: schema.visitForms, date: schema.sessions.date }).from(schema.visitForms)
    .innerJoin(schema.bookings, eq(schema.bookings.id, schema.visitForms.bookingId))
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .where(eq(schema.visitForms.patientId, patientId)).orderBy(desc(schema.sessions.startsAt));
}

/** Read one booking's form for the doctor (logged). */
export async function readForm(staff: { id: string; perms: Set<string> }, bookingId: string) {
  if (!staff.perms.has("forms.view")) fail("forbidden", 403);
  const [f] = await db.select().from(schema.visitForms).where(eq(schema.visitForms.bookingId, bookingId));
  if (!f) return null;
  await audit(staff.id, "visit_form.opened", "booking", bookingId, { patientId: f.patientId });
  return { kind: f.kind as FormKind, answers: f.answers as Answers, status: f.status, byStaff: f.byStaff, submittedAt: f.submittedAt?.toISOString() ?? null, updatedAt: f.updatedAt.toISOString() };
}

/** Is the form of this booking still missing (for the reminder email)? */
export async function formMissing(bookingId: string) {
  const [f] = await db.select({ status: schema.visitForms.status }).from(schema.visitForms).where(eq(schema.visitForms.bookingId, bookingId));
  return f?.status !== "submitted";
}
