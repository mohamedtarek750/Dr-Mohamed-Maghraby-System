import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { QUESTIONS } from "@/content/questions";
import { db, schema } from "../db";
import { fail } from "../lib/errors";
import { audit } from "../lib/audit";
import { hashPassword, randomToken, sha256 } from "../lib/crypto";
import { normalizeEmail, permissionsOf, rolePermissions } from "../auth/core";
import { sendEmail } from "../providers/email";
import { siteChanged } from "../lib/site-cache";
import { env } from "../lib/env";
import { ALL_PERMISSIONS, FOLLOWS, type Permission } from "../lib/permissions";
import { affectedBookings, futureSessionsOfTemplate, ensureSessions, forgetSessionsMemo, lockSessions, takenSeats } from "./schedule";
import { cairoDate, cairoToUtc, addDays, fmtDate } from "../lib/time";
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
/** Resetting someone's password or 2FA hands their account over: only for people holding nothing the actor lacks. */
async function guardNotAbove(a: Actor, userId: string) {
  if (await isOwner(a.id)) return;
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  if (!u) fail("not_found", 404);
  for (const p of await permissionsOf(u!)) if (!a.perms.has(p)) fail("role_above_yours", 403);
}
async function guardRoleAssign(a: Actor, roleId: string) {
  if (await isOwner(a.id)) return;
  const [r] = await db.select().from(schema.roles).where(eq(schema.roles.id, roleId));
  if (!r || r.isOwner) fail("forbidden", 403);
  if ((await rolePermissions(r!)).some((p) => !a.perms.has(p))) fail("role_above_yours", 403);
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
  // a patient account on the same address is a separate account and does not stand in the way
  const [exists] = await db.select().from(schema.users).where(and(eq(schema.users.email, email), eq(schema.users.kind, "staff")));
  if (exists && !exists.removedAt) fail("email_taken");
  const token = randomToken();
  const invite = { name: input.name, roleId: input.roleId, inviteTokenHash: sha256(token), inviteExpiresAt: new Date(Date.now() + 7 * 86400_000) };
  // someone removed earlier comes back as a new invitation on the same record, so their old actions stay under their name
  const [u] = exists
    ? await db.update(schema.users).set({ ...invite, active: true, removedAt: null, passwordHash: null, mustChangePassword: false, emailPrefs: {}, emailAccess: [] }).where(eq(schema.users.id, exists.id)).returning()
    : await db.insert(schema.users).values({ kind: "staff", email, ...invite }).returning();
  if (exists) await db.delete(schema.userPermissionOverrides).where(eq(schema.userPermissionOverrides.userId, exists.id));
  const link = await sendInvite(email, token);
  await audit(a.id, "user.invited", "user", u.id, { email, roleId: input.roleId });
  await (await import("./owner-alerts")).alertStaffAdded(a.id, { name: input.name, email, roleId: input.roleId });
  return { user: u, link: env.showCodesOnScreen() ? link : null };
}
async function sendInvite(email: string, token: string) {
  const link = `${env.appUrl()}/dashboard/invite/${token}`;
  await sendEmail({ to: email, subject: "Your staff account / حساب الموظف", text: `تمت دعوتك لاستخدام لوحة تحكم العيادة. اختر كلمة المرور من الرابط (صالح 7 أيام):\n${link}\n\nYou were invited to the clinic dashboard. Set your password here (valid for 7 days):\n${link}` });
  return link;
}

/**
 * Takes a deactivated staff member off the staff list (owner only). Their sign-in is wiped and the record is kept,
 * hidden, so the activity log and the money records keep showing who did what.
 */
/** The owner lets one staff member switch an e-mail kind on for themself (or takes that offer back). */
export async function setEmailAccess(a: Actor, userId: string, kind: string, on: boolean) {
  if (!(await isOwner(a.id))) fail("owner_only", 403);
  const [u] = await db.select().from(schema.users).where(and(eq(schema.users.id, userId), eq(schema.users.kind, "staff"), isNull(schema.users.removedAt)));
  if (!u) fail("not_found", 404);
  if (await isOwner(userId)) fail("invalid_input");
  const { grantable } = await import("../lib/staff-emails");
  const perms = await permissionsOf(u!);
  if (!grantable((p) => perms.has(p as Permission)).some((k) => k.key === kind)) fail("invalid_input");
  const next = on ? [...new Set([...u!.emailAccess, kind])] : u!.emailAccess.filter((k) => k !== kind);
  await db.update(schema.users).set({ emailAccess: next }).where(eq(schema.users.id, userId));
  await audit(a.id, "user.email_access", "user", userId, { kind, on, name: u!.name, email: u!.email });
}
/** Staff the owner may hand e-mail kinds to, with what each is offered now and what they switched on. */
export async function emailAccessList(a: Actor) {
  if (!(await isOwner(a.id))) fail("owner_only", 403);
  const { grantable } = await import("../lib/staff-emails");
  const rows = await db.select({ u: schema.users, roleAr: schema.roles.nameAr, roleEn: schema.roles.nameEn, isOwner: schema.roles.isOwner }).from(schema.users)
    .innerJoin(schema.roles, eq(schema.roles.id, schema.users.roleId))
    .where(and(eq(schema.users.kind, "staff"), eq(schema.users.active, true), isNull(schema.users.removedAt))).orderBy(asc(schema.users.name));
  const out: { id: string; name: string; email: string; roleAr: string; roleEn: string; kinds: { key: string; allowed: boolean; on: boolean }[] }[] = [];
  for (const r of rows) {
    if (r.isOwner) continue;
    const perms = await permissionsOf(r.u);
    out.push({ id: r.u.id, name: r.u.name || r.u.email, email: r.u.email, roleAr: r.roleAr, roleEn: r.roleEn,
      kinds: grantable((p) => perms.has(p as Permission)).map((k) => ({ key: k.key, allowed: r.u.emailAccess.includes(k.key), on: r.u.emailAccess.includes(k.key) && !!r.u.emailPrefs[k.key] })) });
  }
  return out;
}
export async function removeStaff(a: Actor, userId: string) {
  need(a, "users.manage");
  if (!(await isOwner(a.id))) fail("forbidden", 403);
  if (userId === a.id) fail("invalid_input");
  const [u] = await db.select().from(schema.users).where(and(eq(schema.users.id, userId), eq(schema.users.kind, "staff"), isNull(schema.users.removedAt)));
  if (!u) fail("not_found", 404);
  if (u!.active) fail("deactivate_first", 409);
  await db.update(schema.users).set({ removedAt: new Date(), passwordHash: null, initialPasswordHash: null, inviteTokenHash: null, inviteExpiresAt: null, totpSecret: null, totpEnabled: false, emailOtp2fa: false, backupCodes: [] })
    .where(eq(schema.users.id, userId));
  await db.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
  await db.delete(schema.userPermissionOverrides).where(eq(schema.userPermissionOverrides.userId, userId));
  await audit(a.id, "user.removed", "user", userId, { email: u!.email, name: u!.name });
}

export async function updateStaff(a: Actor, userId: string, input: { name?: string; email?: string; roleId?: string; active?: boolean }) {
  need(a, "users.manage");
  const [u] = await db.select().from(schema.users).where(and(eq(schema.users.id, userId), eq(schema.users.kind, "staff"), isNull(schema.users.removedAt)));
  if (!u) fail("not_found", 404);
  await guardTargetUser(a, userId);
  // changing someone's email or switching them on or off decides who can sign in to that account: never for someone
  // who holds more than the actor (a new email plus "forgot password" would hand over their account)
  const emailChanges = input.email != null && normalizeEmail(input.email) !== u!.email;
  if (userId !== a.id && (emailChanges || (input.active != null && input.active !== u!.active))) await guardNotAbove(a, userId);
  // nobody switches their own account off (it would lock them out with no one able to notice)
  if (userId === a.id && input.active === false && !(await isOwner(a.id))) fail("cannot_deactivate_self", 403);
  if (input.roleId != null && input.roleId !== u!.roleId) {
    if (userId === a.id && !(await isOwner(a.id))) fail("cannot_change_own_permissions", 403);
    await guardRoleAssign(a, input.roleId);
  }
  const patch: Partial<typeof schema.users.$inferInsert> = {};
  let newInvite: { email: string; token: string } | null = null;
  if (input.name != null) patch.name = input.name;
  if (input.email != null) {
    const e = normalizeEmail(input.email);
    const [t] = await db.select().from(schema.users).where(and(eq(schema.users.email, e), eq(schema.users.kind, "staff"), ne(schema.users.id, userId)));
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
  await guardTargetUser(a, userId, { notSelf: true }); // never the Owner
  await guardNotAbove(a, userId); // never someone holding more than the actor
  const temp = `Tmp-${randomToken(6)}9!`;
  await db.update(schema.users).set({ passwordHash: await hashPassword(temp), mustChangePassword: true, failedLogins: 0, lockedUntil: null }).where(and(eq(schema.users.id, userId), eq(schema.users.kind, "staff")));
  await db.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
  await audit(a.id, "user.password_reset", "user", userId);
  return temp;
}
export async function resetStaff2fa(a: Actor, userId: string) {
  need(a, "users.manage");
  await guardTargetUser(a, userId);
  await guardNotAbove(a, userId);
  await db.update(schema.users).set({ totpEnabled: false, totpSecret: null, emailOtp2fa: false, backupCodes: [] }).where(and(eq(schema.users.id, userId), eq(schema.users.kind, "staff")));
  await audit(a.id, "user.2fa_reset", "user", userId);
}

export async function setUserOverride(a: Actor, userId: string, permission: Permission, mode: "grant" | "revoke" | "inherit") {
  need(a, "roles.manage");
  await guardTargetUser(a, userId, { notSelf: true });
  await guardPermission(a, permission);
  if (mode === "grant") {
    const [t] = await db.select({ key: schema.roles.key }).from(schema.users).innerJoin(schema.roles, eq(schema.roles.id, schema.users.roleId)).where(eq(schema.users.id, userId));
    if (t && FOLLOWS[t.key]) fail("role_follows_another", 409);
  }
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
  if (FOLLOWS[r!.key]) fail("role_follows_another", 409); // it has what the role it follows has, nothing of its own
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

export async function addTemplate(a: Actor, given: { branchId: string; weekday: number; startTime: string; endTime: string; defaultMeetingLink?: string | null }) {
  need(a, "schedule.manage");
  if (given.startTime >= given.endTime) fail("invalid_input");
  // the number of places is not part of the schedule: it comes from the clinic settings (beside the prices)
  const places = await placesOfBranch(given.branchId);
  const input = { ...given, capacityRegular: places.regular, capacityUrgent: places.urgent };
  const [t] = await db.insert(schema.scheduleTemplates).values(input).returning();
  await audit(a.id, "schedule.template_added", "template", t.id, input);
  {
    const O = await import("./owner-alerts");
    await O.alertScheduleChange(a.id, { what: "إضافة فترة أسبوعية", branchId: input.branchId, day: `كل ${O.dayName(input.weekday)}`, now: O.span(input.startTime, input.endTime), placesNow: O.places(input.capacityRegular, input.capacityUrgent) });
  }
  const p = await getSetting("policy"); const today = cairoDate();
  forgetSessionsMemo(); await ensureSessions(today, addDays(today, p.bookingWindowDays), [input.branchId]);
  await siteChanged();
  return t;
}

/** Places in each period of a branch: online from its list of places; a clinic from its setting (else its periods as they are). */
export async function placesOfBranch(branchId: string): Promise<{ regular: number; urgent: number }> {
  const [b] = await db.select({ isOnline: schema.branches.isOnline }).from(schema.branches).where(eq(schema.branches.id, branchId));
  if (b?.isOnline) return (await import("./online-seats")).seatCounts(await getSetting("onlineSeats"));
  const saved = (await getSetting("branchPlaces"))[branchId];
  if (saved) return saved;
  const [t] = await db.select().from(schema.scheduleTemplates).where(and(eq(schema.scheduleTemplates.branchId, branchId), eq(schema.scheduleTemplates.active, true))).orderBy(asc(schema.scheduleTemplates.weekday), asc(schema.scheduleTemplates.startTime)).limit(1);
  return t ? { regular: t.capacityRegular, urgent: t.capacityUrgent } : { regular: 13, urgent: 2 };
}
/**
 * Set the places of every period of a clinic branch: its weekly periods and every upcoming period follow, except a day
 * whose places were changed for that day only. Nobody booked loses a place; days now over the number are returned.
 */
export async function saveBranchPlaces(a: Actor, branchId: string, v: { regular: number; urgent: number }) {
  need(a, "prices.manage");
  const [b] = await db.select().from(schema.branches).where(eq(schema.branches.id, branchId));
  if (!b) fail("not_found", 404);
  if (b!.isOnline) fail("invalid_input"); // online places are a list of their own
  if (v.regular + v.urgent < 1) fail("invalid_input");
  const before = await placesOfBranch(branchId);
  const { SIZE_SET_FOR_DAY } = await import("./online-seats");
  const cap = { capacityRegular: v.regular, capacityUrgent: v.urgent };
  const changed = await db.transaction(async (tx) => {
    const cur = await getSetting("branchPlaces", tx);
    await setSetting("branchPlaces", { ...cur, [branchId]: v }, tx);
    await tx.update(schema.scheduleTemplates).set(cap).where(eq(schema.scheduleTemplates.branchId, branchId));
    return tx.update(schema.sessions).set(cap).where(and(eq(schema.sessions.branchId, branchId), eq(schema.sessions.status, "open"), gte(schema.sessions.startsAt, new Date()), sql`not ${sql.raw(SIZE_SET_FOR_DAY)}`))
      .returning({ id: schema.sessions.id, date: schema.sessions.date, startTime: schema.sessions.startTime });
  });
  forgetSessionsMemo();
  await siteChanged();
  await audit(a.id, "settings.branchPlaces_changed", "branch", branchId, { before, after: v });
  {
    const O = await import("./owner-alerts");
    if (before.regular !== v.regular || before.urgent !== v.urgent) await O.alertScheduleChange(a.id, { what: "تغيير عدد الأماكن في كل فترات الفرع", branchId, placesWas: O.places(before.regular, before.urgent), placesNow: O.places(v.regular, v.urgent) });
  }
  const warnings: { date: string; startTime: string; booked: number; capacity: number }[] = [];
  for (const s of changed) {
    const r = await takenSeats(db, s.id, "regular"), u = await takenSeats(db, s.id, "urgent");
    if (r > v.regular || u > v.urgent) warnings.push({ date: s.date, startTime: s.startTime, booked: r + u, capacity: v.regular + v.urgent });
  }
  if (v.regular > before.regular || v.urgent > before.urgent) {
    const { notifyWaitlist } = await import("./waitlist");
    for (const s of changed) await notifyWaitlist(s.id); // more places: tell whoever is waiting
  }
  return { warnings: warnings.sort((x, y) => (x.date + x.startTime).localeCompare(y.date + y.startTime)) };
}

/* Editing a weekly period (times, places, "effective from", booked dates kept or changed): see schedule-changes.ts */
export { updateTemplate, type TemplateInput, type TemplateEditOpts } from "./schedule-changes";
import { updateTemplate } from "./schedule-changes";

/** Email to booking & confirmation staff listing the patients whose time changed. */
export async function notifyStaffScheduleMove(bookingIds: string[], from: string, to: string) {
  if (!bookingIds.length) return;
  const rows = await db.select({ code: schema.bookings.code, name: schema.patientProfiles.fullName, phone: schema.patientProfiles.phone, date: schema.sessions.date })
    .from(schema.bookings).innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId)).where(inArray(schema.bookings.id, bookingIds));
  const lines = [`تم تغيير موعد فترة من ${from} إلى ${to}، ونُقل ${rows.length} مريض تلقائيًا:`, "", ...rows.map((r) => `- ${fmtDate(r.date, "ar")} · ${r.name} · ${r.phone} · ${r.code}`), "", "وصل لكل مريض بريد بالموعد الجديد. يُفضّل التواصل معهم على واتساب للتأكيد.", `${env.appUrl()}/dashboard/calls`];
  const { staffRecipients } = await import("../auth/core");
  for (const email of await staffRecipients("schedule_move")) await sendEmail({ to: email, subject: `تنبيه: تغيير موعد ${rows.length} مريض`, text: lines.join("\n") });
}

export async function deleteTemplate(a: Actor, id: string) {
  need(a, "schedule.manage");
  const [t] = await db.select().from(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.id, id));
  if (!t) fail("not_found", 404);
  await updateTemplate(a, id, { ...t!, active: false }, { bookedDates: "apply" }); // refused with the list while bookings remain
  const [any] = await db.select({ id: schema.sessions.id }).from(schema.sessions).where(eq(schema.sessions.templateId, id)).limit(1);
  if (!any) await db.delete(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.id, id));
  await siteChanged();
  await audit(a.id, "schedule.template_deleted", "branch", t!.branchId, { weekday: t!.weekday, startTime: t!.startTime, endTime: t!.endTime });
}

/**
 * Close one date at one branch. If the date has bookings, nothing is saved: the list comes back and each booking must be
 * moved to another period or cancelled with a full refund first (then close again).
 */
export async function closeDate(a: Actor, input: { branchId: string; date: string; reason?: string }) {
  need(a, "schedule.manage_exceptions");
  let sessions = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, input.branchId), eq(schema.sessions.date, input.date), eq(schema.sessions.status, "open")));
  const affected = await affectedBookings(sessions.map((s) => s.id));
  if (affected.length) fail("affected_bookings", 409, { count: affected.length, bookings: affected.map((x) => ({ id: x.booking.id, code: x.booking.code, name: x.patient.fullName, phone: x.patient.phone, date: x.session.date, startTime: x.session.startTime, endTime: x.session.endTime, branchId: x.session.branchId, status: x.booking.status })) });
  await db.transaction(async (tx) => {
    // lock the day's periods and look again: a booking or hold taken while this was being checked stops the close
    // (every booking locks its period first, and after this commits a new one finds the day closed)
    await lockSessions(tx, sessions.map((s) => s.id));
    const now = await tx.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, input.branchId), eq(schema.sessions.date, input.date), eq(schema.sessions.status, "open")));
    await lockSessions(tx, now.map((s) => s.id)); // a period added to that day meanwhile is locked and closed too
    sessions = now;
    const late = await affectedBookings(sessions.map((s) => s.id), tx);
    if (late.length) fail("affected_bookings", 409, { count: late.length, bookings: late.map((x) => ({ id: x.booking.id, code: x.booking.code, name: x.patient.fullName, phone: x.patient.phone, date: x.session.date, startTime: x.session.startTime, endTime: x.session.endTime, branchId: x.session.branchId, status: x.booking.status })) });
    await tx.insert(schema.scheduleExceptions).values({ branchId: input.branchId, date: input.date, kind: "closed", reason: input.reason });
    for (const s of sessions) {
      const [has] = await tx.select({ id: schema.bookings.id }).from(schema.bookings).where(sql`${schema.bookings.sessionId} = ${s.id} or ${schema.bookings.pendingSessionId} = ${s.id}`).limit(1);
      if (has) await tx.update(schema.sessions).set({ status: "cancelled" }).where(eq(schema.sessions.id, s.id));
      else await tx.delete(schema.sessions).where(eq(schema.sessions.id, s.id));
    }
  });
  await audit(a.id, "schedule.date_closed", "branch", input.branchId, input);
  await (await import("./owner-alerts")).alertScheduleChange(a.id, { what: "إغلاق يوم", branchId: input.branchId, day: fmtDate(input.date, "ar"), note: input.reason });
  return { affected: 0 };
}

export async function addExtraPeriod(a: Actor, input: { branchId: string; date: string; startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number }) {
  need(a, "schedule.manage_exceptions");
  if (input.startTime >= input.endTime) fail("invalid_input");
  const [e] = await db.insert(schema.scheduleExceptions).values({ ...input, kind: "extra" }).returning();
  forgetSessionsMemo(); await ensureSessions(input.date, input.date, [input.branchId]);
  await audit(a.id, "schedule.extra_period", "branch", input.branchId, input);
  {
    const O = await import("./owner-alerts");
    await O.alertScheduleChange(a.id, { what: "إضافة فترة ليوم واحد", branchId: input.branchId, day: fmtDate(input.date, "ar"), now: O.span(input.startTime, input.endTime), placesNow: O.places(input.capacityRegular, input.capacityUrgent) });
  }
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
  {
    const O = await import("./owner-alerts");
    await O.alertScheduleChange(a.id, { what: "تغيير عدد أماكن فترة ليوم واحد", branchId: s!.branchId, day: `${fmtDate(s!.date, "ar")} — ${O.span(s!.startTime, s!.endTime)}`, placesWas: O.places(s!.capacityRegular, s!.capacityUrgent), placesNow: O.places(cap.capacityRegular, cap.capacityUrgent) });
  }
  await (await import("./waitlist")).notifyWaitlist(sessionId); // more places: tell whoever is waiting
}

export async function removeException(a: Actor, id: string) {
  need(a, "schedule.manage_exceptions");
  const [e] = await db.select().from(schema.scheduleExceptions).where(eq(schema.scheduleExceptions.id, id));
  if (!e) fail("not_found", 404);
  if (e!.kind === "keep") {
    // removing a "left as it was" date puts the edited period back on it: only while nobody is booked there
    const sessions = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, e!.branchId), eq(schema.sessions.date, e!.date), eq(schema.sessions.startTime, e!.startTime!), eq(schema.sessions.status, "open")));
    await guardAffected(sessions.map((s) => s.id));
    await db.delete(schema.scheduleExceptions).where(eq(schema.scheduleExceptions.id, id));
    forgetSessionsMemo(); await ensureSessions(e!.date, e!.date, [e!.branchId]);
    await audit(a.id, "schedule.exception_removed", "exception", id, { kind: e!.kind, date: e!.date });
    return;
  }
  if (e!.kind === "removed") {
    // a weekly period merged away on this date comes back only if it does not run into a period held that day
    const clash = (await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, e!.branchId), eq(schema.sessions.date, e!.date), eq(schema.sessions.status, "open"))))
      .filter((s) => s.startTime < e!.endTime! && e!.startTime! < s.endTime);
    if (clash.length) fail("period_overlap", 409, { periods: clash.map((s) => ({ startTime: s.startTime, endTime: s.endTime })) });
    await db.delete(schema.scheduleExceptions).where(eq(schema.scheduleExceptions.id, id));
    forgetSessionsMemo(); await ensureSessions(e!.date, e!.date, [e!.branchId]);
    await audit(a.id, "schedule.exception_removed", "exception", id, { kind: e!.kind, date: e!.date });
    return;
  }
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
/** Upcoming bookings of a branch that still need finishing or refunding (kept places, holds, moves waiting for payment). */
export async function openBookingsOfBranch(branchId: string) {
  const [r] = (await db.execute(sql`select count(*)::int as n from bookings b join sessions s on s.id = b.session_id
    where s.branch_id = ${branchId} and s.ends_at > now()
      and (b.status = 'confirmed' or (b.status in ('awaiting_transfer', 'pending_payment') and b.hold_expires_at > now()))`)) as unknown as { n: number }[];
  const [p] = (await db.execute(sql`select count(*)::int as n from bookings b join sessions s on s.id = b.pending_session_id
    where s.branch_id = ${branchId} and b.pending_hold_expires_at > now()`)) as unknown as { n: number }[];
  return Number(r?.n ?? 0) + Number(p?.n ?? 0);
}
/**
 * Closing a branch (or switching off online consultations, which is the online branch) is the Owner's decision,
 * and only once every upcoming booking there was seen, moved, or cancelled and refunded.
 */
export async function setBranchActive(a: Actor, branchId: string, active: boolean) {
  if (!(await isOwner(a.id))) fail("owner_only", 403);
  if (!active) { const n = await openBookingsOfBranch(branchId); if (n) fail("branch_has_bookings", 409, { count: n }); }
  await db.update(schema.branches).set({ active }).where(eq(schema.branches.id, branchId));
  forgetSessionsMemo();
  await siteChanged();
  await audit(a.id, active ? "branch.opened" : "branch.closed", "branch", branchId, {});
}

export async function saveBranch(a: Actor, id: string | null, input: Omit<typeof schema.branches.$inferInsert, "id" | "createdAt">, prices?: { regular: number; urgent: number | null }) {
  need(a, "branches.manage");
  if (id) {
    const [cur] = await db.select().from(schema.branches).where(eq(schema.branches.id, id));
    if (!cur) fail("not_found", 404);
    // opening or closing goes through setBranchActive (Owner only, no open bookings)
    if (input.active !== undefined && input.active !== cur!.active) await setBranchActive(a, id, !!input.active);
    await db.update(schema.branches).set({ ...input, active: undefined }).where(eq(schema.branches.id, id)); await siteChanged(); await audit(a.id, "branch.updated", "branch", id, input); return id;
  }
  // a new branch never goes live free of charge: its prices are set with it
  if (!input.isOnline && (!prices || prices.regular < 1)) fail("price_required");
  const [b] = await db.insert(schema.branches).values(input).returning();
  await db.insert(schema.branchPrices).values([{ branchId: b.id, visitType: "regular", price: prices?.regular ?? 0 }, { branchId: b.id, visitType: "urgent", price: prices?.urgent ?? 0, offered: !!prices?.urgent }]);
  await siteChanged();
  await audit(a.id, "branch.created", "branch", b.id, input);
  return b.id;
}
export async function savePrice(a: Actor, branchId: string, visitType: string, price: number, offered: boolean) {
  need(a, "prices.manage");
  if (!Number.isInteger(price) || price < 0) fail("invalid_amount");
  const [before] = await db.select().from(schema.branchPrices).where(and(eq(schema.branchPrices.branchId, branchId), eq(schema.branchPrices.visitType, visitType)));
  await db.insert(schema.branchPrices).values({ branchId, visitType, price, offered }).onConflictDoUpdate({ target: [schema.branchPrices.branchId, schema.branchPrices.visitType], set: { price, offered } });
  await siteChanged();
  await audit(a.id, "price.changed", "branch", branchId, { visitType, from: before?.price, to: price, offered });
}
export async function saveMethod(a: Actor, key: string, input: { enabled: boolean; instructionsAr?: string | null; instructionsEn?: string | null }) {
  need(a, "payment_methods.manage");
  // only these three fields: a method's kind, key and gateway setup are never changed from the dashboard
  const text = (x: unknown) => (x == null ? null : String(x).slice(0, 2000));
  const patch = { enabled: input.enabled === true, instructionsAr: text(input.instructionsAr), instructionsEn: text(input.instructionsEn) };
  const [m] = await db.update(schema.paymentMethods).set(patch).where(eq(schema.paymentMethods.key, key)).returning({ key: schema.paymentMethods.key });
  if (!m) fail("not_found", 404);
  await siteChanged();
  await audit(a.id, "payment_method.changed", "payment_method", key, patch);
}
const SETTING_PERM: Record<SettingKey, Permission> = { policy: "policies.manage", contact: "contact.manage", transfer: "payment_methods.manage", identity: "content.manage", onlinePricing: "prices.manage", onlineRules: "prices.manage", restCycle: "schedule.manage", clinicRules: "roles.manage", onlineSeats: "prices.manage", branchPlaces: "prices.manage", monthlyReport: "roles.manage", weeklyDigest: "roles.manage", dailyDigest: "roles.manage", mailAlerts: "roles.manage", questions: "content.manage", monthTarget: "reports.profit" };
/** Settings only the Owner (the doctor) may change, whatever permissions others were given. */
const OWNER_ONLY: SettingKey[] = ["clinicRules", "monthlyReport", "weeklyDigest", "dailyDigest", "mailAlerts", "monthTarget"];
export async function saveSetting<K extends SettingKey>(a: Actor, key: K, value: (typeof DEFAULTS)[K]) {
  need(a, SETTING_PERM[key]);
  if (OWNER_ONLY.includes(key) && !(await isOwner(a.id))) fail("owner_only", 403);
  const before = await getSetting(key);
  await setSetting(key, value);
  await siteChanged();
  await audit(a.id, `settings.${key}_changed`, "settings", key, { before, after: value });
}
export async function saveContent(a: Actor, key: string, ar: string, en: string) {
  need(a, "content.manage");
  await db.insert(schema.contentBlocks).values({ key, ar, en }).onConflictDoUpdate({ target: schema.contentBlocks.key, set: { ar, en, version: sql`${schema.contentBlocks.version} + 1`, updatedAt: new Date() } });
  await siteChanged();
  await audit(a.id, "content.changed", "content", key);
}

/** Take a question page off the site, or put it back. The text and the video stay as they are. */
export async function setQuestionHidden(a: Actor, slug: string, hidden: boolean) {
  need(a, "content.manage");
  if (!QUESTIONS.some((q) => q.slug === slug)) fail("not_found", 404);
  const cur = new Set((await getSetting("questions")).hidden);
  if (cur.has(slug) === hidden) return;
  if (hidden) cur.add(slug); else cur.delete(slug);
  await setSetting("questions", { hidden: [...cur].sort() });
  await siteChanged();
  await audit(a.id, hidden ? "question.hidden" : "question.shown", "question", slug);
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
  // courtesy visits in the period (by the day of the visit): no money, shown beside the income so the numbers explain themselves
  const courtesy = await db.select({ id: schema.bookings.id, code: schema.bookings.code, date: schema.sessions.date, patient: schema.patientProfiles.fullName, br: schema.branches.nameAr, brEn: schema.branches.nameEn, by: schema.users.name, note: schema.bookings.internalNotes })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .leftJoin(schema.users, eq(schema.users.id, schema.bookings.createdBy))
    .where(and(eq(schema.bookings.complimentary, true), eq(schema.bookings.status, "confirmed"), gte(schema.sessions.date, from), lte(schema.sessions.date, to)))
    .orderBy(asc(schema.sessions.date));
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
    byStaff: by((r) => (r.p.channel === "manual" ? r.by || "—" : "gateway")), daily: [...daily.entries()], rows, refundRows: refunds, courtesy,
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
