import { it, expect } from "vitest";
import { eq, and } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, staffActor } from "./helpers";
import { updateTemplate } from "@/server/services/admin";
import { ensureSessions } from "@/server/services/schedule";
import { cairoDate, addDays } from "@/server/lib/time";

it("editing a weekly period replaces its future sessions", async () => {
  await resetDb();
  const owner = await staffActor("owner");
  const [br] = await db.select().from(schema.branches).where(eq(schema.branches.slug, "mohandessin"));
  await ensureSessions(cairoDate(), addDays(cairoDate(), 30), [br.id]);
  const tpls = await db.select().from(schema.scheduleTemplates).where(and(eq(schema.scheduleTemplates.branchId, br.id), eq(schema.scheduleTemplates.weekday, 0)));

  for (const t of tpls) await updateTemplate(owner, t.id, { ...t, startTime: t.startTime === "13:00" ? "11:00" : "17:00", endTime: t.startTime === "13:00" ? "13:00" : "19:00", active: true });
  const { gte } = await import("drizzle-orm");
  const sun = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, br.id), eq(schema.sessions.status, "open"), gte(schema.sessions.startsAt, new Date())));
  const times = [...new Set(sun.filter((s) => new Date(s.date + "T12:00:00Z").getUTCDay() === 0).map((s) => s.startTime))].sort();
  expect(times).toEqual(["11:00", "17:00"]);
});
