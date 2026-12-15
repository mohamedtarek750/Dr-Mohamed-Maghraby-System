import { beforeEach, describe, expect, it } from "vitest";
import { and, asc, eq, gt } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor, CONSENTS } from "./helpers";
import { DEFAULT_ROLES, ALL_PERMISSIONS, FOLLOWS } from "@/server/lib/permissions";
import { createPatientHold, createManualBooking, rescheduleBooking, cancelByStaff, cancelByPatient, approveRefund } from "@/server/services/bookings";
import { patientBooking, patientBookings } from "@/server/services/views";
import { updateStaff, inviteStaff, resetStaffPassword, setRolePermission, updateTemplate, closeDate, savePrice } from "@/server/services/admin";
import { myProfiles } from "@/server/services/patients";
import { startGatewayPayment, mockCheckoutOutcome } from "@/server/services/payments";
import { setUserOverride } from "@/server/services/admin";
import { permissionsOf } from "@/server/auth/core";

beforeEach(async () => { await resetDb(); });

describe("default roles", () => {
  it("each default role has exactly the permissions of section 4", async () => {
    for (const r of DEFAULT_ROLES) {
      const a = await staffActor(r.key);
      // a role that follows another (the developer follows the manager) has that role's list
      const list = FOLLOWS[r.key] ? DEFAULT_ROLES.find((x) => x.key === FOLLOWS[r.key])!.perms : r.perms;
      expect([...a.perms].sort()).toEqual([...list].sort());
    }
    const owner = await staffActor("owner");
    expect(owner.perms.size).toBe(ALL_PERMISSIONS.length);
  });

  it("booking staff cannot open documents, finance or refunds; confirmation staff cannot change bookings", async () => {
    const yara = await staffActor("booking_staff");
    for (const p of ["documents.view", "reports.financial", "payments.refund", "prices.manage", "policies.manage"]) expect(yara.perms.has(p as never)).toBe(false);
    // the clinic manager runs the whole schedule: fixed schedule, rest weeks and exceptions
    for (const p of ["schedule.manage", "schedule.manage_exceptions"]) expect(yara.perms.has(p as never)).toBe(true);
    const jana = await staffActor("confirmation_staff");
    const s = await makeSession();
    const { patient } = await makePatient();
    await expect(createManualBooking(jana, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" })).rejects.toThrow("forbidden");
    const owner = await staffActor("owner");
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    const t = await makeSession("mohandessin", 100);
    await expect(rescheduleBooking({ id: jana.id, isPatient: false, perms: jana.perms }, b.id, { sessionId: t.id, visitType: "regular" })).rejects.toThrow("forbidden");
    await expect(cancelByStaff(jana, b.id, "x")).rejects.toThrow("forbidden");
    await expect(savePrice(jana, s.branchId, "regular", 1, true)).rejects.toThrow("forbidden");
    await expect(closeDate(jana, { branchId: s.branchId, date: s.date })).rejects.toThrow("forbidden");
  });

  it("individual overrides switch a permission on or off for one user", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    await setUserOverride(owner, yara.id, "documents.view", "grant");
    await setUserOverride(owner, yara.id, "bookings.cancel", "revoke");
    const p = await permissionsOf(yara.user);
    expect(p.has("documents.view")).toBe(true);
    expect(p.has("bookings.cancel")).toBe(false);
    await expect(setUserOverride(yara, owner.id, "documents.view", "revoke")).rejects.toThrow("forbidden");
  });

  it("only an owner hands out the owner role; staff managers cannot invite, promote or take over an owner", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    const jana = await staffActor("confirmation_staff");
    yara.perms.add("users.manage"); // the clinic gave its manager the staff screen
    const [ownerRole] = await db.select().from(schema.roles).where(eq(schema.roles.key, "owner"));
    const [bookingRole] = await db.select().from(schema.roles).where(eq(schema.roles.key, "booking_staff"));
    const [confirmRole] = await db.select().from(schema.roles).where(eq(schema.roles.key, "confirmation_staff"));
    // a manager: no new owner, no promotion (of someone else or herself), no change to the owner's account
    await expect(inviteStaff(yara, { email: "sneaky@staff.local", name: "S", roleId: ownerRole.id })).rejects.toThrow("forbidden");
    await expect(updateStaff(yara, jana.id, { roleId: ownerRole.id })).rejects.toThrow("forbidden");
    await expect(updateStaff(yara, yara.id, { roleId: ownerRole.id })).rejects.toThrow("cannot_change_own_permissions");
    await expect(updateStaff(yara, owner.id, { roleId: confirmRole.id })).rejects.toThrow("forbidden");
    await expect(updateStaff(yara, owner.id, { email: "taken-over@staff.local" })).rejects.toThrow("forbidden");
    await expect(resetStaffPassword(yara, owner.id)).rejects.toThrow();
    expect((await db.select().from(schema.users).where(eq(schema.users.email, "sneaky@staff.local"))).length).toBe(0);
    // someone without the staff permission cannot invite at all
    await expect(inviteStaff(jana, { email: "x@staff.local", name: "X", roleId: confirmRole.id })).rejects.toThrow("forbidden");
    // a job holding a permission the manager lacks is above hers
    const lacks = (await db.select().from(schema.permissions)).find((p) => !yara.perms.has(p.key as never))!;
    await setRolePermission(owner, confirmRole.id, lacks.key as never, true);
    await expect(inviteStaff(yara, { email: "above@staff.local", name: "A", roleId: confirmRole.id })).rejects.toThrow("role_above_yours");
    await setRolePermission(owner, confirmRole.id, lacks.key as never, false);
    // what she may do: a job at or below her own; the owner may hand out any job
    expect((await inviteStaff(yara, { email: "new-confirm@staff.local", name: "N", roleId: confirmRole.id })).user.roleId).toBe(confirmRole.id);
    expect((await inviteStaff(yara, { email: "new-manager@staff.local", name: "M", roleId: bookingRole.id })).user.roleId).toBe(bookingRole.id);
    expect((await inviteStaff(owner, { email: "second-doctor@staff.local", name: "D", roleId: ownerRole.id })).user.roleId).toBe(ownerRole.id);
  });

  it("the owner role cannot lose permissions and the last owner cannot be deactivated", async () => {
    const owner = await staffActor("owner");
    const [role] = await db.select().from(schema.roles).where(eq(schema.roles.key, "owner"));
    await expect(setRolePermission(owner, role.id, "users.manage", false)).rejects.toThrow("forbidden");
    await expect(updateStaff(owner, owner.id, { active: false })).rejects.toThrow("last_owner");
  });
});

describe("patient isolation", () => {
  it("one patient cannot read or act on another patient's data by changing an ID", async () => {
    const a = await makePatient();
    const b = await makePatient();
    const s = await makeSession();
    const hold = await createPatientHold({ accountId: a.user.id, patientId: a.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    expect(await patientBooking(b.user.id, hold.id)).toBeNull();
    expect((await patientBookings(b.user.id)).length).toBe(0);
    expect((await myProfiles(b.user.id)).some((p) => p.id === a.patient.id)).toBe(false);
    await expect(startGatewayPayment(b.user.id, hold.id, "paymob_card")).rejects.toThrow("not_found");
    await expect(cancelByPatient(b.user.id, hold.id)).rejects.toThrow("not_found");
    // using someone else's patient profile for a booking is refused
    await expect(createPatientHold({ accountId: b.user.id, patientId: a.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS })).rejects.toThrow("forbidden");
    const { paymentId } = await startGatewayPayment(a.user.id, hold.id, "paymob_card");
    await expect(mockCheckoutOutcome(b.user.id, paymentId, "succeed")).rejects.toThrow("not_found");
    const t = await makeSession("mohandessin", 100);
    await mockCheckoutOutcome(a.user.id, paymentId, "succeed");
    await expect(rescheduleBooking({ id: b.user.id, isPatient: true, perms: new Set() }, hold.id, { sessionId: t.id, visitType: "regular" })).rejects.toThrow("contact_clinic_to_reschedule");
    void approveRefund;
  });
});

describe("schedule changes", () => {
  it("changing a period that has bookings forces each one to be resolved; capacity can drop below bookings", async () => {
    const owner = await staffActor("owner");
    const [br] = await db.select().from(schema.branches).where(eq(schema.branches.slug, "mohandessin"));
    const [tpl] = await db.select().from(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.branchId, br.id)).limit(1);
    const { ensureSessions } = await import("@/server/services/schedule");
    const { cairoDate, addDays } = await import("@/server/lib/time");
    await ensureSessions(cairoDate(), addDays(cairoDate(), 30), [br.id]);
    // a period that has not started yet (a period running right now is not "upcoming")
    const [sess] = await db.select().from(schema.sessions).where(and(eq(schema.sessions.templateId, tpl.id), gt(schema.sessions.startsAt, new Date()))).orderBy(asc(schema.sessions.startsAt)).limit(1);
    const { patient } = await makePatient();
    const bk = await createManualBooking(owner, { sessionId: sess.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await expect(updateTemplate(owner, tpl.id, { ...tpl, startTime: "14:00", active: true })).rejects.toThrow("affected_bookings");
    await expect(closeDate(owner, { branchId: br.id, date: sess.date })).rejects.toThrow("affected_bookings");
    // lowering capacity is allowed, bookings stay
    await expect(updateTemplate(owner, tpl.id, { ...tpl, capacityRegular: 0, active: true })).rejects.toThrow("affected_bookings"); // asks which dates first
    const r = await updateTemplate(owner, tpl.id, { ...tpl, capacityRegular: 0, active: true }, { bookedDates: "apply" });
    expect(r.warnings?.length).toBeGreaterThan(0);
    const [still] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, bk.id));
    expect(still.status).toBe("confirmed");
    // resolve by cancelling, then the change goes through
    await cancelByStaff(owner, bk.id, "clinic closed", true);
    await closeDate(owner, { branchId: br.id, date: sess.date });
  });
});

describe("no one hands out more than they have", () => {
  it("a manager can only grant permissions they hold and cannot touch the owner or themselves", async () => {
    const { setUserOverride: ov, setRolePermission: rp, updateStaff: up } = await import("@/server/services/admin");
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    const jana = await staffActor("confirmation_staff");
    const [bs] = await db.select().from(schema.roles).where(eq(schema.roles.key, "booking_staff"));
    const [cs] = await db.select().from(schema.roles).where(eq(schema.roles.key, "confirmation_staff"));
    await rp(owner, bs.id, "roles.manage", true);
    yara.perms.add("roles.manage"); yara.perms.add("users.manage");
    await expect(ov(yara, jana.id, "reports.profit", "grant")).rejects.toThrow("permission_not_yours");
    await expect(rp(yara, cs.id, "reports.profit", true)).rejects.toThrow("permission_not_yours");
    await ov(yara, jana.id, "expenses.manage", "grant");
    await expect(ov(yara, yara.id, "expenses.manage", "grant")).rejects.toThrow("cannot_change_own_permissions");
    await expect(ov(yara, owner.id, "expenses.manage", "revoke")).rejects.toThrow("forbidden");
    const [ownerRole] = await db.select().from(schema.roles).where(eq(schema.roles.isOwner, true));
    await expect(up(yara, jana.id, { roleId: ownerRole.id })).rejects.toThrow();
    await rp(owner, cs.id, "reports.profit", true);
    await ov(owner, jana.id, "reports.profit", "grant");
  });
});
