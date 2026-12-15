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
      .onConflictDoUpdate({ target: [schema.users.email, schema.users.kind], set: { passwordHash: hash, mustChangePassword: false, active: true, failedLogins: 0, lockedUntil: null } });
  }
  await db.execute(sql`delete from rate_limits`);
  // e2e runs at any hour: open the manual-transfer window all day on the test database
  const [tr] = await db.select().from(schema.settings).where(eq(schema.settings.key, "transfer"));
  const v = { ...((tr?.value as object) ?? {}), number: "01095042201", accountName: "Test", whatsapp: "01055011901", windowOpen: "00:00", windowClose: "23:59" };
  await db.insert(schema.settings).values({ key: "transfer", value: v }).onConflictDoUpdate({ target: schema.settings.key, set: { value: v } });
  await pg.end();
}
main().catch(async (e) => { console.error(e); await pg.end(); process.exit(1); });
