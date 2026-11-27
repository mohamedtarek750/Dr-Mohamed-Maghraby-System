import { eq, sql } from "drizzle-orm";
import { db, schema, sql as pg } from "../../src/server/db";
import { hashPassword } from "../../src/server/lib/crypto";

export const E2E_PASSWORD = "E2e-Passw0rd!";
const USERS: [string, string][] = [["e2e-booking@test.local", "booking_staff"], ["e2e-confirm@test.local", "confirmation_staff"], ["e2e-owner@test.local", "owner"]];

async function main() {
  const hash = await hashPassword(E2E_PASSWORD);
  for (const [email, roleKey] of USERS) {
    const [role] = await db.select().from(schema.roles).where(eq(schema.roles.key, roleKey));
    await db.insert(schema.users).values({ kind: "staff", email, name: `E2E ${roleKey}`, roleId: role.id, passwordHash: hash, mustChangePassword: false, emailVerifiedAt: new Date() })
      .onConflictDoUpdate({ target: schema.users.email, set: { passwordHash: hash, mustChangePassword: false, active: true, failedLogins: 0, lockedUntil: null } });
  }
  await db.execute(sql`delete from rate_limits`);
  await pg.end();
}
main().catch(async (e) => { console.error(e); await pg.end(); process.exit(1); });
