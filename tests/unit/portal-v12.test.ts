import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { signUp, signIn, permissionsOf, staffRecipients, requestPasswordReset, acceptInvite } from "@/server/auth/core";
import { inviteStaff, setRolePermission, setUserOverride } from "@/server/services/admin";
import { removeProfile, createProfile, myProfiles, possibleMatches, linkProfile } from "@/server/services/patients";
import { addDocument, filePrescriptionUnderVisit } from "@/server/services/documents";
import { portalData } from "@/server/services/portal";
import { hashPassword } from "@/server/lib/crypto";

const role = async (key: string) => (await db.select().from(schema.roles).where(eq(schema.roles.key, key)))[0];
const file = async () => (await db.insert(schema.files).values({ storage: "db", data: Buffer.from("x"), mime: "image/jpeg", size: 1 }).returning())[0].id;
const booked = async (accountId: string, patientId: string, hoursAhead: number, status = "confirmed") => {
  const s = await makeSession("mohandessin", hoursAhead);
  const [b] = await db.insert(schema.bookings).values({ code: `T-${Math.random()}`, sessionId: s.id, visitType: "regular", patientId, accountId, status, price: 2000, amountPaid: 2000, source: "online" }).returning();
  return b;
};

describe("one address, a patient account and a staff account", () => {
  beforeEach(resetDb);

  it("a patient's address can be invited to the team; each sign-in page opens its own account", async () => {
    const owner = await staffActor("owner");
    const email = "dev@example.test";
    const { user: asPatient } = await signUp({ email, password: "patient-pass-1", phone: "01000000001", name: "Dev Person", locale: "ar", ip: "1.1.1.1", consent: true });
    await expect(signUp({ email, password: "patient-pass-1", phone: "01000000002", name: "Dev Person", locale: "ar", ip: "1.1.1.1", consent: true })).rejects.toThrow("email_taken");

    const inv = await inviteStaff(owner, { email, name: "Dev Person", roleId: (await role("developer")).id });
    expect(inv.user.id).not.toBe(asPatient.id);
    expect(inv.user.kind).toBe("staff");
    await expect(inviteStaff(owner, { email, name: "Again", roleId: (await role("developer")).id })).rejects.toThrow("email_taken");
    // the invitation sets the staff password; the patient password does not open the dashboard
    await db.update(schema.users).set({ inviteTokenHash: (await import("@/server/lib/crypto")).sha256("tok"), inviteExpiresAt: new Date(Date.now() + 3600_000) }).where(eq(schema.users.id, inv.user.id));
    await acceptInvite("tok", "Staff-Pass-12345!");
    await expect(signIn({ email, password: "patient-pass-1", ip: "2.2.2.2", staff: true })).rejects.toThrow("bad_credentials");
    await expect(signIn({ email, password: "Staff-Pass-12345!", ip: "3.3.3.3", staff: false })).rejects.toThrow("bad_credentials");
    expect((await signIn({ email, password: "patient-pass-1", ip: "4.4.4.4", staff: false })).user.id).toBe(asPatient.id);
    expect((await signIn({ email, password: "Staff-Pass-12345!", ip: "5.5.5.5", staff: true })).user.id).toBe(inv.user.id);
    // a reset asked for from the staff page goes to the staff account only
    await requestPasswordReset(email, "6.6.6.6", true);
    const codes = await db.select().from(schema.verificationCodes).where(eq(schema.verificationCodes.purpose, "reset_password"));
    expect(codes.map((c) => c.userId)).toEqual([inv.user.id]);
  });

  it("the developer has exactly what the manager has, follows her changes, and is never given more", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    const dev = await staffActor("developer");
    const same = async () => expect([...(await permissionsOf(dev.user))].sort()).toEqual([...(await permissionsOf(yara.user))].sort());
    await same();
    const p = await permissionsOf(dev.user);
    for (const no of ["reports.financial", "reports.profit", "prices.manage", "users.manage", "roles.manage", "documents.view"]) expect(p.has(no as never)).toBe(false);
    // the manager's job changes: the developer changes with it
    const manager = await role("booking_staff");
    await setRolePermission(owner, manager.id, "bookings.cancel", false);
    expect((await permissionsOf(dev.user)).has("bookings.cancel")).toBe(false);
    await same();
    await setRolePermission(owner, manager.id, "bookings.cancel", true);
    // its own list cannot be edited, and no extra permission is handed to the person
    const developer = await role("developer");
    await expect(setRolePermission(owner, developer.id, "reports.financial", true)).rejects.toThrow("role_follows_another");
    await expect(setUserOverride(owner, dev.id, "reports.financial", "grant")).rejects.toThrow("role_follows_another");
    await db.insert(schema.userPermissionOverrides).values({ userId: dev.id, permission: "reports.financial", granted: true }); // even if one is written directly
    (await import("@/server/auth/core")).forgetPermissions();
    expect((await permissionsOf(dev.user)).has("reports.financial")).toBe(false);
    // taking one away from the person is allowed
    await setUserOverride(owner, dev.id, "bookings.cancel", "revoke");
    expect((await permissionsOf(dev.user)).has("bookings.cancel")).toBe(false);
    // the manager may add a developer (nothing in it is above her); day-to-day alerts do not go to the developer
    yara.perms.add("users.manage");
    const inv = await inviteStaff(yara, { email: "dev2@example.test", name: "Dev Two", roleId: developer.id });
    expect(inv.user.roleId).toBe(developer.id);
    await db.update(schema.users).set({ passwordHash: await hashPassword("x") }).where(eq(schema.users.id, dev.id));
    const to = await staffRecipients("new_booking");
    expect(to).toContain(yara.user.email);
    expect(to).not.toContain(dev.user.email);
  });
});

describe("the patient's own account", () => {
  beforeEach(resetDb);

  it("removes a person added by mistake; keeps the clinic's file of one who visited; never the last one or one with a booking ahead", async () => {
    const { user, patient } = await makePatient();
    await expect(removeProfile(user.id, patient.id)).rejects.toThrow("last_profile");
    const extra = await createProfile({ accountId: user.id, fullName: "Added By Mistake", phone: "01000000009", createdBy: user.id });
    const doc = await addDocument({ patientId: extra.id, fileId: await file(), docType: "lab", uploadedBy: user.id });
    // someone else's record is not theirs to remove
    const other = await makePatient();
    await expect(removeProfile(other.user.id, extra.id)).rejects.toThrow("not_found");
    expect(await removeProfile(user.id, extra.id)).toEqual({ keptByClinic: false });
    expect(await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.id, extra.id))).toHaveLength(0);
    expect(await db.select().from(schema.documents).where(eq(schema.documents.id, doc.id))).toHaveLength(0);
    expect(await db.select().from(schema.files).where(eq(schema.files.id, doc.fileId))).toHaveLength(0);

    // a relative who visited: a booking ahead blocks; once it is past, the file leaves the account and stays with the clinic
    const son = await createProfile({ accountId: user.id, fullName: "Son Of Patient", phone: user.phone!, createdBy: user.id });
    const ahead = await booked(user.id, son.id, 48);
    await expect(removeProfile(user.id, son.id)).rejects.toThrow("profile_open_booking");
    await db.update(schema.sessions).set({ startsAt: new Date(Date.now() - 86400_000), endsAt: new Date(Date.now() - 80000_000) }).where(eq(schema.sessions.id, ahead.sessionId));
    expect(await removeProfile(user.id, son.id)).toEqual({ keptByClinic: true });
    const [kept] = await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.id, son.id));
    expect(kept).toMatchObject({ accountId: null, fullName: "Son Of Patient", anonymized: false });
    expect(kept.leftAccountAt).not.toBeNull();
    expect((await db.select().from(schema.bookings).where(eq(schema.bookings.id, ahead.id)))[0].accountId).toBeNull();
    expect((await myProfiles(user.id)).map((p) => p.id)).toEqual([patient.id]);
    expect((await portalData(user.id)).rows).toHaveLength(0);
    // it is not offered to the team as "probably this account" (same phone), yet staff can still link it back on purpose
    expect((await possibleMatches()).some((m) => m.profile_id === son.id)).toBe(false);
    const owner = await staffActor("owner");
    await linkProfile(owner, son.id, user.id);
    expect((await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.id, son.id)))[0]).toMatchObject({ accountId: user.id, leftAccountAt: null });
  });

  it("a prescription uploaded on its own is filed under a visit of the same person only", async () => {
    const { user, patient } = await makePatient();
    const wife = await createProfile({ accountId: user.id, fullName: "Wife Of Patient", phone: "01000000008", createdBy: user.id });
    const mine = await booked(user.id, patient.id, -48);
    const hers = await booked(user.id, wife.id, -24);
    const rx = await addDocument({ patientId: patient.id, fileId: await file(), docType: "prescription", uploadedBy: user.id });
    const before = await portalData(user.id);
    expect(before.prescriptionsOf(mine.id)).toHaveLength(0);
    await expect(filePrescriptionUnderVisit(user.id, rx.id, hers.id)).rejects.toThrow("visit_not_yours");
    const stranger = await makePatient();
    await expect(filePrescriptionUnderVisit(stranger.user.id, rx.id, mine.id)).rejects.toThrow("not_found");
    await filePrescriptionUnderVisit(user.id, rx.id, mine.id);
    const after = await portalData(user.id);
    expect(after.prescriptionsOf(mine.id).map((x) => x.d.id)).toEqual([rx.id]);
    expect(after.prescriptionsOf(hers.id)).toHaveLength(0);
    // a paper the clinic uploaded is not the patient's to move
    const owner = await staffActor("owner");
    const byClinic = await addDocument({ patientId: patient.id, fileId: await file(), docType: "prescription", uploadedBy: owner.id });
    await expect(filePrescriptionUnderVisit(user.id, byClinic.id, mine.id)).rejects.toThrow("not_found");
    void and;
  });
});
