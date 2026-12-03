import { execSync } from "node:child_process";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { seed } from "@/server/db/seed";
import { addDays, cairoDate, cairoToUtc } from "@/server/lib/time";
import { permissionsOf } from "@/server/auth/core";

let ready = false;
export async function resetDb() {
  if (!ready) {
    execSync("npx tsx src/server/db/migrate.ts", { env: { ...process.env }, stdio: "ignore" });
    ready = true;
  }
  await db.execute(sql`truncate bookings, booking_events, payments, refunds, documents, files, staff_alerts, sessions,
    patient_profiles, auth_sessions, verification_codes, rate_limits, audit_log, email_outbox, schedule_exceptions,
    employees, recurring_expenses, expenses, user_permission_overrides, users, role_permissions, roles, schedule_templates, branch_prices, branches, settings, content_blocks, payment_methods cascade`);
  await seed();
}

let n = 0;
export async function makePatient() {
  const k = ++n;
  const [u] = await db.insert(schema.users).values({ kind: "patient", email: `p${k}_${Date.now()}@test.local`, name: "Test", phone: `010${String(k).padStart(8, "0")}`, emailVerifiedAt: new Date() }).returning();
  const [p] = await db.insert(schema.patientProfiles).values({ accountId: u.id, fullName: "Patient Test Name", age: 30, phone: `010${String(k).padStart(8, "0")}` }).returning();
  return { user: u, patient: p };
}

export async function branch(slug: string) {
  const [b] = await db.select().from(schema.branches).where(eq(schema.branches.slug, slug));
  return b;
}

/** Create a session directly (bypassing templates) starting `hoursAhead` from now. */
export async function makeSession(slug = "mohandessin", hoursAhead = 72, cap: [number, number] = [13, 2]) {
  const b = await branch(slug);
  const start = new Date(Date.now() + hoursAhead * 3600_000);
  const d = cairoDate(start);
  const t = `${String(new Date(start).getUTCHours()).padStart(2, "0")}:${String(start.getUTCMinutes()).padStart(2, "0")}-${n++}`;
  const [s] = await db.insert(schema.sessions).values({
    branchId: b.id, date: d, startTime: t, endTime: "23:59", startsAt: start, endsAt: new Date(start.getTime() + 7200_000),
    capacityRegular: cap[0], capacityUrgent: cap[1],
  }).returning();
  return s;
}
export { addDays, cairoToUtc };

export async function staffActor(roleKey: string) {
  const [role] = await db.select().from(schema.roles).where(eq(schema.roles.key, roleKey));
  const [u] = await db.insert(schema.users).values({ kind: "staff", email: `${roleKey}_${n++}@staff.local`, roleId: role.id }).returning();
  return { id: u.id, user: u, perms: await permissionsOf(u) };
}

export const CONSENTS = { terms: new Date().toISOString(), privacy: new Date().toISOString(), telemedicine: new Date().toISOString() };
