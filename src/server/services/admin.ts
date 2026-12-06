import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { fail } from "../lib/errors";
import { audit } from "../lib/audit";
import { hashPassword, randomToken, sha256 } from "../lib/crypto";
import { normalizeEmail } from "../auth/core";
import { sendEmail } from "../providers/email";
import { env } from "../lib/env";
import { ALL_PERMISSIONS, type Permission } from "../lib/permissions";
import { affectedBookings, futureSessionsOfTemplate, ensureSessions, forgetSessionsMemo, takenSeats } from "./schedule";
import { cairoDate, cairoToUtc, addDays } from "../lib/time";
import { getSetting, setSetting, type SettingKey, DEFAULTS } from "./settings";
import { notifyBooking } from "./notify";

type Actor = { id: string; perms: Set<string> };
const need = (a: Actor, p: Permission) => { if (!a.perms.has(p)) fail("forbidden", 403); };

/* No one can hand out more than they have: only the Owner (doctor) may grant permissions they hold
   and others don't; other managers can grant/revoke only permissions they hold themselves,
   never touch an Owner account or their own permissions, and never assign a role above their own. */
async function isOwner(userId: string) {
  const [r] = await db.select({ o: schema.roles.isOwner }).from(schema.users).innerJoin(schema.roles, eq(schema.roles.id, schema.users.roleId)).where(eq(schema.users.id, userId));
  return !!r?.o;
}
async function guardTargetUser(a: Actor, userId: string, opts: { notSelf?: boolean } = {}) {
  if (await isOwner(a.id)) return;
  if (opts.notSelf && userId === a.id) fail("cannot_change_own_permissions", 403);
  if (await isOwner(userId)) fail("forbidden", 403);
}
async function guardRoleAssign(a: Actor, roleId: string) {
  if (await isOwner(a.id)) return;
  const [r] = await db.select().from(schema.roles).where(eq(schema.roles.id, roleId));
  if (!r || r.isOwner) fail("forbidden", 403);
  const perms = await db.select({ p: schema.rolePermissions.permission }).from(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, roleId));
  if (perms.some((x) => !a.perms.has(x.p))) fail("role_above_yours", 403);
}
async function guardPermission(a: Actor, permission: string) {
  if (await isOwner(a.id)) return;
  if (!a.perms.has(permission)) fail("permission_not_yours", 403);
}

/* ---------------- Staff users ---------------- */
export async function inviteStaff(a: Actor, input: { email: string; name: string; roleId: string }) {
  need(a, "users.manage");
  await guardRoleAssign(a, input.roleId);
  const email = normalizeEmail(input.email);
  const [exists] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (exists) fail("email_taken");
  const token = randomToken();
  const [u] = await db.insert(schema.users).values({ kind: "staff", email, name: input.name, roleId: input.roleId, inviteTokenHash: sha256(token), inviteExpiresAt: new Date(Date.now() + 7 * 86400_000) }).returning();
  const link = await sendInvite(email, token);
  await audit(a.id, "user.invited", "user", u.id, { email, roleId: input.roleId });
  return { user: u, link: env.showCodesOnScreen() ? link : null };
}
async function sendInvite(email: string, token: string) {
  const link = `${env.appUrl()}/dashboard/invite/${token}`;
  await sendEmail({ to: email, subject: "Your staff account / حساب الموظف", text: `تمت دعوتك لاستخدام لوحة تحكم العيادة. اختر كلمة المرور من الرابط (صالح 7 أيام):\n${link}\n\nYou were invited to the clinic dashboard. Set your password here (valid for 7 days):\n${link}` });
  return link;
}

export async function updateStaff(a: Actor, userId: string, input: { name?: string; email?: string; roleId?: string; active?: boolean }) {
  need(a, "users.manage");
  const [u] = await db.select().from(schema.users).where(and(eq(schema.users.id, userId), eq(schema.users.kind, "staff")));
  if (!u) fail("not_found", 404);
  await guardTargetUser(a, userId);
  if (input.roleId != null && input.roleId !== u!.roleId) {
    if (userId === a.id && !(await isOwner(a.id))) fail("cannot_change_own_permissions", 403);
    await guardRoleAssign(a, input.roleId);
  }
  const patch: Partial<typeof schema.users.$inferInsert> = {};
  let newInvite: { email: string; token: string } | null = null;
  if (input.name != null) patch.name = input.name;
  if (input.email != null) {
    const e = normalizeEmail(input.email);
    const [t] = await db.select().from(schema.users).where(and(eq(schema.users.email, e), ne(schema.users.id, userId)));
    if (t) fail("email_taken");
    patch.email = e;
    // an invitation not yet accepted: the old link (sent to the wrong address) stops working and a new one goes to the new address
    if (u!.inviteTokenHash && e !== u!.email) {
      const token = randomToken();
      patch.inviteTokenHash = sha256(token); patch.inviteExpiresAt = new Date(Date.now() + 7 * 86400_000);
      newInvite = { email: e, token };
    }
  }
  if (input.roleId != null) patch.roleId = input.roleId;
  if (input.active != null) patch.active = input.active;
  // keep at least one active Owner
  if (patch.active === false || (patch.roleId && patch.roleId !== u!.roleId)) {
    const [ownerRole] = await db.select().from(schema.roles).where(eq(schema.roles.isOwner, true));
    if (u!.roleId === ownerRole.id) {
      // only owners who can actually sign in count (an invitation not yet accepted does not)
      const owners = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.roleId, ownerRole.id), eq(schema.users.active, true), ne(schema.users.id, userId), isNull(schema.users.inviteTokenHash), isNotNull(schema.users.passwordHash)));
      if (!owners.length) fail("last_owner");
    }
  }
  await db.update(schema.users).set(patch).where(eq(schema.users.id, userId));
  if (patch.active === false) await db.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
  await audit(a.id, "user.updated", "user", userId, { ...patch, passwordHash: undefined, inviteTokenHash: undefined });
  if (newInvite) { const link = await sendInvite(newInvite.email, newInvite.token); return { link: env.showCodesOnScreen() ? link : null }; }
  return { link: null };
}

export async function resetStaffPassword(a: Actor, userId: string) {
  need(a, "users.manage");
  const temp = `Tmp-${randomToken(6)}9!`;
  await db.update(schema.users).set({ passwordHash: await hashPassword(temp), mustChangePassword: true, failedLogins: 0, lockedUntil: null }).where(and(eq(schema.users.id, userId), eq(schema.users.kind, "staff")));
  await db.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
  await audit(a.id, "user.password_reset", "user", userId);
  return temp;
}
export async function resetStaff2fa(a: Actor, userId: string) {
  need(a, "users.manage");
  await db.update(schema.users).set({ totpEnabled: false, totpSecret: null, emailOtp2fa: false, backupCodes: [] }).where(and(eq(schema.users.id, userId), eq(schema.users.kind, "staff")));
  await audit(a.id, "user.2fa_reset", "user", userId);
}

export async function setUserOverride(a: Actor, userId: string, permission: Permission, mode: "grant" | "revoke" | "inherit") {
  need(a, "roles.manage");
  await guardTargetUser(a, userId, { notSelf: true });
  await guardPermission(a, permission);
  await db.delete(schema.userPermissionOverrides).where(and(eq(schema.userPermissionOverrides.userId, userId), eq(schema.userPermissionOverrides.permission, permission)));
  if (mode !== "inherit") await db.insert(schema.userPermissionOverrides).values({ userId, permission, granted: mode === "grant" });
  { const { forgetPermissions } = await import("../auth/core"); forgetPermissions(); } // after the change, so no old copy is cached again
  await audit(a.id, "permission.user_override", "user", userId, { permission, mode });
}

/* ---------------- Roles ---------------- */
export async function createRole(a: Actor, input: { nameAr: string; nameEn: string }) {
  need(a, "roles.manage");
  const [r] = await db.insert(schema.roles).values({ key: `role_${randomToken(4).toLowerCase()}`, nameAr: input.nameAr, nameEn: input.nameEn || input.nameAr }).returning();
  await audit(a.id, "role.created", "role", r.id, input);
  return r;
}
export async function setRolePermission(a: Actor, roleId: string, permission: Permission, on: boolean) {
  need(a, "roles.manage");
  if (!ALL_PERMISSIONS.includes(permission)) fail("invalid_input");
  const [r] = await db.select().from(schema.roles).where(eq(schema.roles.id, roleId));
  if (!r) fail("not_found", 404);
  if (r!.isOwner) fail("forbidden", 403); // Owner always has everything
  await guardPermission(a, permission);
  const { forgetPermissions } = await import("../auth/core"); forgetPermissions();
  if (on) await db.insert(schema.rolePermissions).values({ roleId, permission }).onConflictDoNothing();
  else await db.delete(schema.rolePermissions).where(and(eq(schema.rolePermissions.roleId, roleId), eq(schema.rolePermissions.permission, permission)));
  await audit(a.id, "permission.role_changed", "role", roleId, { permission, on });
}
export async function deleteRole(a: Actor, roleId: string) {
  need(a, "roles.manage");
  const [r] = await db.select().from(schema.roles).where(eq(schema.roles.id, roleId));
  if (!r || r.isOwner) fail("forbidden", 403);
  const [inUse] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.roleId, roleId)).limit(1);
  if (inUse) fail("role_in_use");
  await db.delete(schema.roles).where(eq(schema.roles.id, roleId));
  await audit(a.id, "role.deleted", "role", roleId);
}

/* ---------------- Schedule ---------------- */
export class AffectedError extends Error { constructor(public bookings: { id: string; code: string; name: string; date: string; startTime: string }[]) { super("affected_bookings"); } }
async function guardAffected(sessionIds: string[]) {
  const list = await affectedBookings(sessionIds);
  if (list.length) fail("affected_bookings", 409, { bookings: list.map((x) => ({ id: x.booking.id, code: x.booking.code, name: x.patient.fullName, date: x.session.date, startTime: x.session.startTime })) });
}

export async function addTemplate(a: Actor, input: { branchId: string; weekday: number; startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number; defaultMeetingLink?: string | null }) {
  need(a, "schedule.manage");
  if (input.startTime >= input.endTime) fail("invalid_input");
  const [t] = await db.insert(schema.scheduleTemplates).values(input).returning();
  await audit(a.id, "schedule.template_added", "template", t.id, input);
  const p = await getSetting("policy"); const today = cairoDate();
  forgetSessionsMemo(); await ensureSessions(today, addDays(today, p.bookingWindowDays), [input.branchId]);
  return t;
}

/** Changing times or removing a period that has bookings requires resolving each booking first. */
export async function updateTemplate(a: Actor, id: string, input: { startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number; defaultMeetingLink?: string | null; active: boolean }, opts: { moveBookings?: boolean } = {}) {
  need(a, "schedule.manage");
  const [t] = await db.select().from(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.id, id));
  if (!t) fail("not_found", 404);
  const timeChanged = t!.startTime !== input.startTime || t!.endTime !== input.endTime;
  const future = await futureSessionsOfTemplate(id);
  if (timeChanged && input.active && opts.moveBookings) {
    const affected = await affectedBookings(future.map((s) => s.id));
    if (affected.length) return moveTemplateWithBookings(a, t!, input, future, affected);
  }
  if (timeChanged || !input.active) {
    const list = await affectedBookings(future.map((s) => s.id));
    if (list.length) fail("affected_bookings", 409, { canMove: timeChanged && input.active, count: list.length, bookings: list.map((x) => ({ id: x.booking.id, code: x.booking.code, name: x.patient.fullName, date: x.session.date, startTime: x.session.startTime })) });
  }
  await db.transaction(async (tx) => {
    await tx.update(schema.scheduleTemplates).set(input).where(eq(schema.scheduleTemplates.id, id));
    if (timeChanged || !input.active) {
      // no active bookings remain: drop future sessions of this period (history keeps sessions with past bookings)
      for (const s of future) {
        const [has] = await tx.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.sessionId, s.id)).limit(1);
        if (has) await tx.update(schema.sessions).set({ status: "cancelled" }).where(eq(schema.sessions.id, s.id));
        else await tx.delete(schema.sessions).where(eq(schema.sessions.id, s.id));
      }
    } else {
      // capacity (lowering below bookings is allowed; existing bookings stay) and default link
      const ids = future.map((s) => s.id);
      if (ids.length) await tx.update(schema.sessions).set({ capacityRegular: input.capacityRegular, capacityUrgent: input.capacityUrgent, meetingLink: input.defaultMeetingLink ?? null })
        .where(and(inArray(schema.sessions.id, ids), sql`not exists (select 1 from schedule_exceptions e where e.branch_id = sessions.branch_id and e.date = sessions.date and e.kind = 'capacity' and e.start_time = sessions.start_time)`));
    }
  });
  await audit(a.id, "schedule.template_updated", "template", id, { before: t, after: input });
  const p = await getSetting("policy"); const today = cairoDate();
  forgetSessionsMemo(); await ensureSessions(today, addDays(today, p.bookingWindowDays), [t!.branchId]);
  if (!timeChanged && input.active && (input.capacityRegular > t!.capacityRegular || input.capacityUrgent > t!.capacityUrgent)) {
    const { notifyWaitlist } = await import("./waitlist");
    for (const s of future) await notifyWaitlist(s.id); // more places in every upcoming period of this template
  }
}

/**
 * The doctor changes a weekly period's time while patients are booked: everyone moves to the new time on the same date.
 * Refused (nothing changes) if, on any date, the new period has fewer places than the patients who would move there.
 */
async function moveTemplateWithBookings(
  a: Actor, t: typeof schema.scheduleTemplates.$inferSelect,
  input: { startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number; defaultMeetingLink?: string | null; active: boolean },
  future: (typeof schema.sessions.$inferSelect)[],
  affected: Awaited<ReturnType<typeof affectedBookings>>,
) {
  // capacity check per date (including anyone already booked in a period that starts at the new time)
  const short: { date: string; regular: number; urgent: number }[] = [];
  for (const s of future) {
    const here = affected.filter((x) => x.session.id === s.id);
    if (!here.length) continue;
    const [existing] = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, s.branchId), eq(schema.sessions.date, s.date), eq(schema.sessions.startTime, input.startTime)));
    const alreadyR = existing && existing.id !== s.id ? await takenSeats(db, existing.id, "regular") : 0;
    const alreadyU = existing && existing.id !== s.id ? await takenSeats(db, existing.id, "urgent") : 0;
    const r = here.filter((x) => x.booking.visitType === "regular").length + alreadyR - input.capacityRegular;
    const u = here.filter((x) => x.booking.visitType === "urgent").length + alreadyU - input.capacityUrgent;
    if (r > 0 || u > 0) short.push({ date: s.date, regular: Math.max(0, r), urgent: Math.max(0, u) });
  }
  if (short.length) fail("move_capacity_short", 409, { short });

  const moved: { bookingId: string; date: string }[] = [];
  await db.transaction(async (tx) => {
    await tx.update(schema.scheduleTemplates).set(input).where(eq(schema.scheduleTemplates.id, t.id));
    for (const s of future) {
      const here = affected.filter((x) => x.session.id === s.id);
      let [target] = await tx.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, s.branchId), eq(schema.sessions.date, s.date), eq(schema.sessions.startTime, input.startTime)));
      if (target && target.id === s.id) target = undefined as never;
      if (target && target.status !== "open") {
        if (target.status === "emergency") fail("invalid_input");
        [target] = await tx.update(schema.sessions).set({ status: "open", endTime: input.endTime, endsAt: cairoToUtc(s.date, input.endTime), capacityRegular: input.capacityRegular, capacityUrgent: input.capacityUrgent, templateId: t.id, exceptionId: null })
          .where(eq(schema.sessions.id, target.id)).returning();
      }
      if (!target) {
        [target] = await tx.insert(schema.sessions).values({
          branchId: s.branchId, date: s.date, startTime: input.startTime, endTime: input.endTime,
          startsAt: cairoToUtc(s.date, input.startTime), endsAt: cairoToUtc(s.date, input.endTime),
          capacityRegular: input.capacityRegular, capacityUrgent: input.capacityUrgent, templateId: t.id, meetingLink: s.meetingLink,
        }).returning();
      }
      for (const x of here) {
        await tx.update(schema.bookings).set({ sessionId: target.id, callStatus: "not_called" }).where(eq(schema.bookings.id, x.booking.id));
        await tx.insert(schema.bookingEvents).values({ bookingId: x.booking.id, type: "moved_by_schedule_change", data: { from: `${s.startTime}-${s.endTime}`, to: `${input.startTime}-${input.endTime}`, date: s.date }, actorId: a.id });
        moved.push({ bookingId: x.booking.id, date: s.date });
      }
      await tx.update(schema.bookings).set({ pendingSessionId: target.id }).where(eq(schema.bookings.pendingSessionId, s.id));
      const [left] = await tx.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.sessionId, s.id)).limit(1);
      if (left) await tx.update(schema.sessions).set({ status: "cancelled" }).where(eq(schema.sessions.id, s.id));
      else await tx.delete(schema.sessions).where(eq(schema.sessions.id, s.id));
    }
    // future sessions of this period without bookings: drop, they will be recreated at the new time
    for (const s of future.filter((s) => !affected.some((x) => x.session.id === s.id))) {
      const [has] = await tx.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.sessionId, s.id)).limit(1);
      if (!has) await tx.delete(schema.sessions).where(eq(schema.sessions.id, s.id));
    }
    const [br] = await tx.select().from(schema.branches).where(eq(schema.branches.id, t.branchId));
    await tx.insert(schema.staffAlerts).values({
      kind: "schedule_moved",
      message: `تم تغيير موعد فترة ${br?.nameAr ?? ""} (${t.startTime}–${t.endTime} ← ${input.startTime}–${input.endTime}) ونقل ${moved.length} مريض للموعد الجديد. تم إرسال بريد لكل مريض؛ يُفضّل إبلاغهم على واتساب أيضًا.`,
    });
  });
  await audit(a.id, "schedule.template_moved_with_bookings", "template", t.id, { before: t, after: input, moved: moved.length });
  for (const m of moved) await notifyBooking(m.bookingId, "schedule_changed", { note: "تم تغيير موعد الفترة بواسطة العيادة، وتم نقل حجزك تلقائيًا للموعد الجديد في نفس اليوم دون أي تكلفة. / The clinic changed this period's time and your booking was moved to the new time on the same day at no cost." });
  await notifyStaffScheduleMove(moved.map((m) => m.bookingId), `${t.startTime}–${t.endTime}`, `${input.startTime}–${input.endTime}`);
  const p = await getSetting("policy"); const today = cairoDate();
  forgetSessionsMemo(); await ensureSessions(today, addDays(today, p.bookingWindowDays), [t.branchId]);
  return { moved: moved.length };
}

/** Email to booking & confirmation staff listing the patients whose time changed. */
async function notifyStaffScheduleMove(bookingIds: string[], from: string, to: string) {
  if (!bookingIds.length) return;
  const { permissionsOf } = await import("../auth/core");
  const rows = await db.select({ code: schema.bookings.code, name: schema.patientProfiles.fullName, phone: schema.patientProfiles.phone, date: schema.sessions.date })
    .from(schema.bookings).innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId)).where(inArray(schema.bookings.id, bookingIds));
  const staff = await db.select().from(schema.users).where(and(eq(schema.users.kind, "staff"), eq(schema.users.active, true)));
  const lines = [`تم تغيير موعد فترة من ${from} إلى ${to}، ونُقل ${rows.length} مريض تلقائيًا:`, "", ...rows.map((r) => `- ${r.date} · ${r.name} · ${r.phone} · ${r.code}`), "", "وصل لكل مريض بريد بالموعد الجديد. يُفضّل التواصل معهم على واتساب للتأكيد.", `${env.appUrl()}/dashboard/calls`];
  const { alertPermissions } = await import("../auth/core");
  for (const u of staff) {
    const p = await alertPermissions(u);
    if (p.has("bookings.confirm_transfer") || p.has("bookings.set_call_status")) await sendEmail({ to: u.email, subject: `تنبيه: تغيير موعد ${rows.length} مريض`, text: lines.join("\n") });
  }
}

export async function deleteTemplate(a: Actor, id: string) {
  need(a, "schedule.manage");
  const [t] = await db.select().from(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.id, id));
  if (!t) fail("not_found", 404);
  await updateTemplate(a, id, { ...t!, active: false });
  const [any] = await db.select({ id: schema.sessions.id }).from(schema.sessions).where(eq(schema.sessions.templateId, id)).limit(1);
  if (!any) await db.delete(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.id, id));
}

export async function closeDate(a: Actor, input: { branchId: string; date: string; reason?: string; withBookings?: boolean }) {
  need(a, "schedule.manage_exceptions");
  const sessions = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, input.branchId), eq(schema.sessions.date, input.date), eq(schema.sessions.status, "open")));
  const affected = await affectedBookings(sessions.map((s) => s.id));
  if (affected.length && !input.withBookings) fail("affected_bookings", 409, { canClose: true, count: affected.length, bookings: affected.map((x) => ({ id: x.booking.id, code: x.booking.code, name: x.patient.fullName, date: x.session.date, startTime: x.session.startTime })) });
  const unpaid: string[] = [], transferSent: string[] = [];
  const wa = (await getSetting("transfer")).whatsapp;
  await db.transaction(async (tx) => {
    await tx.insert(schema.scheduleExceptions).values({ branchId: input.branchId, date: input.date, kind: "closed", reason: input.reason });
    for (const s of sessions) {
      const [has] = await tx.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.sessionId, s.id)).limit(1);
      if (has) await tx.update(schema.sessions).set({ status: "cancelled" }).where(eq(schema.sessions.id, s.id));
      else await tx.delete(schema.sessions).where(eq(schema.sessions.id, s.id));
    }
    // unpaid holds in a closed day simply end; paid bookings stay confirmed and the patient is moved for free.
    // A transfer whose screenshot already arrived is money sent: it stays for the team to confirm, then move or refund.
    for (const x of affected) if (x.booking.status !== "confirmed") {
      const receiptIn = x.booking.status === "awaiting_transfer" && (
        (!!x.booking.holdExpiresAt && x.booking.holdExpiresAt >= x.session.startsAt)
        || (await tx.select({ id: schema.documents.id }).from(schema.documents).where(and(eq(schema.documents.bookingId, x.booking.id), eq(schema.documents.docType, "receipt"))).limit(1)).length > 0);
      if (receiptIn) {
        // money sent for a day that no longer exists: keep it in the transfer queue for two weeks, past the period's start
        await tx.update(schema.bookings).set({ holdExpiresAt: new Date(Math.max(Date.now() + 14 * 86_400_000, x.booking.holdExpiresAt?.getTime() ?? 0)) }).where(eq(schema.bookings.id, x.booking.id));
        transferSent.push(x.booking.id); continue;
      }
      await tx.update(schema.bookings).set({ status: "cancelled", holdExpiresAt: null, cancelledBy: "clinic", cancelReason: "day_closed" }).where(eq(schema.bookings.id, x.booking.id));
      unpaid.push(x.booking.id);
    }
    if (affected.length) await tx.insert(schema.staffAlerts).values({ kind: "day_closed", message: `أُغلق يوم ${input.date} وفيه ${affected.length} حجز — تواصلوا معهم لنقل الموعد مجانًا أو إرجاع المبلغ${transferSent.length ? `. منهم ${transferSent.length} حوّلوا ورفعوا الإيصال ولم يُراجَع بعد: راجعوا التحويل أولًا` : ""} / Day ${input.date} closed with ${affected.length} bookings` });
  });
  await audit(a.id, "schedule.date_closed", "branch", input.branchId, { ...input, affected: affected.length });
  for (const x of affected) {
    if (unpaid.includes(x.booking.id)) await notifyBooking(x.booking.id, "cancelled", { note: "أغلقت العيادة هذا اليوم. يمكنك حجز موعد آخر من الموقع. / The clinic closed this day. You can book another time on the website." });
    else await notifyBooking(x.booking.id, "schedule_changed", { note: `نعتذر، أغلقت العيادة هذا اليوم. تواصل معنا على واتساب ${wa} لنقل موعدك مجانًا، أو لإلغائه واسترداد المبلغ كاملًا. / Sorry, the clinic closed this day. Contact us on WhatsApp ${wa} to move your appointment for free, or to cancel it for a full refund.` });
  }
  return { affected: affected.length };
}

export async function addExtraPeriod(a: Actor, input: { branchId: string; date: string; startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number }) {
  need(a, "schedule.manage_exceptions");
  if (input.startTime >= input.endTime) fail("invalid_input");
  const [e] = await db.insert(schema.scheduleExceptions).values({ ...input, kind: "extra" }).returning();
  forgetSessionsMemo(); await ensureSessions(input.date, input.date, [input.branchId]);
  await audit(a.id, "schedule.extra_period", "branch", input.branchId, input);
  return e;
}

export async function overrideCapacity(a: Actor, sessionId: string, cap: { capacityRegular: number; capacityUrgent: number }) {
  need(a, "schedule.manage");
  const [s] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId));
  if (!s) fail("not_found", 404);
  await db.transaction(async (tx) => {
    await tx.update(schema.sessions).set(cap).where(eq(schema.sessions.id, sessionId));
    await tx.delete(schema.scheduleExceptions).where(and(eq(schema.scheduleExceptions.branchId, s!.branchId), eq(schema.scheduleExceptions.date, s!.date), eq(schema.scheduleExceptions.kind, "capacity"), eq(schema.scheduleExceptions.startTime, s!.startTime)));
    if (s!.templateId) await tx.insert(schema.scheduleExceptions).values({ branchId: s!.branchId, date: s!.date, kind: "capacity", startTime: s!.startTime, endTime: s!.endTime, ...cap });
  });
  await audit(a.id, "schedule.capacity_override", "session", sessionId, cap);
  await (await import("./waitlist")).notifyWaitlist(sessionId); // more places: tell whoever is waiting
}

export async function removeException(a: Actor, id: string) {
  need(a, "schedule.manage_exceptions");
  const [e] = await db.select().from(schema.scheduleExceptions).where(eq(schema.scheduleExceptions.id, id));
  if (!e) fail("not_found", 404);
  if (e!.kind === "extra") {
    const sessions = await db.select().from(schema.sessions).where(eq(schema.sessions.exceptionId, id));
    await guardAffected(sessions.map((s) => s.id));
    for (const s of sessions) {
      const [has] = await db.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.sessionId, s.id)).limit(1);
      if (has) await db.update(schema.sessions).set({ status: "cancelled" }).where(eq(schema.sessions.id, s.id));
      else await db.delete(schema.sessions).where(eq(schema.sessions.id, s.id));
    }
  }
  await db.delete(schema.scheduleExceptions).where(eq(schema.scheduleExceptions.id, id));
  if (e!.kind === "closed") {
    // ensureSessions reopens exactly the periods planned for that day (not periods removed earlier for other reasons)
    forgetSessionsMemo(); await ensureSessions(e!.date, e!.date, [e!.branchId]);
    const { notifyWaitlistForDate } = await import("./waitlist");
    await notifyWaitlistForDate(e!.branchId, e!.date);
  }
  await audit(a.id, "schedule.exception_removed", "exception", id, { kind: e!.kind, date: e!.date });
}

/** Staff cancel by clinic for a closed day: free move or full refund for the patient. */
export async function notifyScheduleChange(bookingId: string) { await notifyBooking(bookingId, "schedule_changed"); }

/* ---------------- Clinic settings ---------------- */
export async function saveBranch(a: Actor, id: string | null, input: Omit<typeof schema.branches.$inferInsert, "id" | "createdAt">) {
  need(a, "branches.manage");
  if (id) { await db.update(schema.branches).set(input).where(eq(schema.branches.id, id)); await audit(a.id, "branch.updated", "branch", id, input); return id; }
  const [b] = await db.insert(schema.branches).values(input).returning();
  await db.insert(schema.branchPrices).values([{ branchId: b.id, visitType: "regular", price: 0 }, { branchId: b.id, visitType: "urgent", price: 0, offered: false }]);
  await audit(a.id, "branch.created", "branch", b.id, input);
  return b.id;
}
export async function savePrice(a: Actor, branchId: string, visitType: string, price: number, offered: boolean) {
  need(a, "prices.manage");
  if (!Number.isInteger(price) || price < 0) fail("invalid_amount");
  const [before] = await db.select().from(schema.branchPrices).where(and(eq(schema.branchPrices.branchId, branchId), eq(schema.branchPrices.visitType, visitType)));
  await db.insert(schema.branchPrices).values({ branchId, visitType, price, offered }).onConflictDoUpdate({ target: [schema.branchPrices.branchId, schema.branchPrices.visitType], set: { price, offered } });
  await audit(a.id, "price.changed", "branch", branchId, { visitType, from: before?.price, to: price, offered });
}
export async function saveMethod(a: Actor, key: string, input: { enabled: boolean; instructionsAr?: string | null; instructionsEn?: string | null }) {
  need(a, "payment_methods.manage");
  await db.update(schema.paymentMethods).set(input).where(eq(schema.paymentMethods.key, key));
  await audit(a.id, "payment_method.changed", "payment_method", key, input);
}
const SETTING_PERM: Record<SettingKey, Permission> = { policy: "policies.manage", contact: "contact.manage", transfer: "payment_methods.manage", identity: "content.manage", onlinePricing: "prices.manage", onlineRules: "prices.manage" };
export async function saveSetting<K extends SettingKey>(a: Actor, key: K, value: (typeof DEFAULTS)[K]) {
  need(a, SETTING_PERM[key]);
  const before = await getSetting(key);
  await setSetting(key, value);
  await audit(a.id, `settings.${key}_changed`, "settings", key, { before, after: value });
}
export async function saveContent(a: Actor, key: string, ar: string, en: string) {
  need(a, "content.manage");
  await db.insert(schema.contentBlocks).values({ key, ar, en }).onConflictDoUpdate({ target: schema.contentBlocks.key, set: { ar, en, version: sql`${schema.contentBlocks.version} + 1`, updatedAt: new Date() } });
  await audit(a.id, "content.changed", "content", key);
}

/* ---------------- Reports ---------------- */
export async function financeReport(from: string, to: string) {
  const start = cairoToUtc(from, "00:00"), end = cairoToUtc(addDays(to, 1), "00:00");
  const rows = await db.select({ p: schema.payments, br: schema.branches.nameAr, brEn: schema.branches.nameEn, vt: schema.bookings.visitType, by: schema.users.name })
    .from(schema.payments)
    .innerJoin(schema.bookings, eq(schema.bookings.id, schema.payments.bookingId))
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .leftJoin(schema.users, eq(schema.users.id, schema.payments.recordedBy))
    .where(and(eq(schema.payments.status, "succeeded"), gte(schema.payments.processedAt, start), lte(schema.payments.processedAt, end)))
    .orderBy(asc(schema.payments.processedAt));
  const refunds = await db.select().from(schema.refunds).where(and(eq(schema.refunds.status, "sent"), gte(schema.refunds.sentAt, start), lte(schema.refunds.sentAt, end)));
  const sum = (arr: number[]) => arr.reduce((x, y) => x + y, 0);
  const by = <K extends string>(f: (r: (typeof rows)[number]) => K) => {
    const m = new Map<K, number>(); for (const r of rows) m.set(f(r), (m.get(f(r)) ?? 0) + r.p.amount); return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const daily = new Map<string, number>();
  for (let d = from; d <= to; d = addDays(d, 1)) daily.set(d, 0);
  for (const r of rows) { const d = cairoDate(r.p.processedAt!); daily.set(d, (daily.get(d) ?? 0) + r.p.amount); }
  return {
    total: sum(rows.map((r) => r.p.amount)), refunds: sum(refunds.map((r) => r.amount)), count: rows.length,
    byMethod: by((r) => r.p.method), byChannel: by((r) => r.p.channel), byBranch: by((r) => `${r.br}|${r.brEn}`), byVisitType: by((r) => r.vt),
    byStaff: by((r) => (r.p.channel === "manual" ? r.by || "—" : "gateway")), daily: [...daily.entries()], rows, refundRows: refunds,
  };
}

export async function overview(today: string) {
  // today plus the next working day(s): look a week ahead and keep the first two days that have periods
  const until = addDays(today, 7);
  await ensureSessions(today, until);
  const { sessionsWithCounts } = await import("./schedule");
  const all = await sessionsWithCounts({ from: today, to: until });
  const days = [...new Set(all.map((x) => x.date))].sort().slice(0, 2);
  const sessions = all.filter((x) => days.includes(x.date));
  const [{ n: awaiting }] = (await db.execute(sql`select count(*)::int as n from bookings where status = 'awaiting_transfer' and hold_expires_at > now()`)) as unknown as { n: number }[];
  const [{ n: refundsPending }] = (await db.execute(sql`select count(*)::int as n from refunds where status in ('requested','approved')`)) as unknown as { n: number }[];
  const alerts = await db.select().from(schema.staffAlerts).where(sql`${schema.staffAlerts.resolvedAt} is null`).orderBy(desc(schema.staffAlerts.createdAt)).limit(20);
  const onlineToSchedule = await db.select({ id: schema.bookings.id, code: schema.bookings.code, date: schema.sessions.date, name: schema.patientProfiles.fullName })
    .from(schema.bookings).innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(and(eq(schema.branches.isOnline, true), eq(schema.bookings.status, "confirmed"), sql`${schema.bookings.appointmentTime} is null`, gte(schema.sessions.endsAt, new Date())))
    .orderBy(asc(schema.sessions.date)).limit(50);
  // emergencies recorded by staff (any time of the day) so they show next to the periods
  const emergencies = days.length ? await db.select({ id: schema.bookings.id, name: schema.patientProfiles.fullName, time: schema.bookings.appointmentTime, sessionId: schema.bookings.sessionId, branchId: schema.sessions.branchId, date: schema.sessions.date })
    .from(schema.bookings).innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(and(eq(schema.bookings.visitType, "emergency"), eq(schema.bookings.status, "confirmed"), inArray(schema.sessions.date, days))) : [];
  return { sessions, awaiting, refundsPending, alerts, onlineToSchedule, emergencies };
}

/** Yesterday's confirmed patients: everyone counts as attended unless booking staff mark "did not come". */
export async function attendanceFor(date: string) {
  return db.select({ id: schema.bookings.id, name: schema.patientProfiles.fullName, noShowAt: schema.bookings.noShowAt, seenAt: schema.bookings.seenAt, startTime: schema.sessions.startTime, branchAr: schema.branches.nameAr, branchEn: schema.branches.nameEn })
    .from(schema.bookings).innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(and(eq(schema.sessions.date, date), eq(schema.bookings.status, "confirmed"), sql`${schema.sessions.status} <> 'cancelled'`))
    .orderBy(asc(schema.sessions.startTime), asc(schema.patientProfiles.fullName));
}
