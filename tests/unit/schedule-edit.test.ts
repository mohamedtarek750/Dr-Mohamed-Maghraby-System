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

it("changing a period's time moves its booked patients with it and emails each one; a smaller period only warns", async () => {
  await resetDb();
  const owner = await staffActor("owner");
  const { createManualBooking } = await import("@/server/services/bookings");
  const { makePatient } = await import("./helpers");
  const [br] = await db.select().from(schema.branches).where(eq(schema.branches.slug, "mohandessin"));
  await ensureSessions(cairoDate(), addDays(cairoDate(), 30), [br.id]);
  const [tpl] = await db.select().from(schema.scheduleTemplates).where(and(eq(schema.scheduleTemplates.branchId, br.id), eq(schema.scheduleTemplates.weekday, 6), eq(schema.scheduleTemplates.startTime, "13:00")));
  const { gte } = await import("drizzle-orm");
  const [sess] = await db.select().from(schema.sessions).where(and(eq(schema.sessions.templateId, tpl.id), gte(schema.sessions.startsAt, new Date()))).limit(1);
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) { const { patient } = await makePatient(); ids.push((await createManualBooking(owner, { sessionId: sess.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" })).id); }

  // the Owner is first asked which dates the change applies to
  const ask = await updateTemplate(owner, tpl.id, { ...tpl, startTime: "12:00", endTime: "14:00", active: true }).catch((e) => e);
  expect(ask.code).toBe("affected_bookings");
  expect(ask.details.needsChoice).toBe(true);
  expect(ask.details.dates.map((d: { date: string }) => d.date)).toContain(sess.date);
  // applied with only 2 places for 3 patients: everyone moves, nobody is dropped, a warning is shown
  const r = await updateTemplate(owner, tpl.id, { ...tpl, startTime: "12:00", endTime: "14:00", capacityRegular: 2, active: true }, { bookedDates: "apply" });
  expect(r.moved).toBe(3);
  expect(r.warnings?.length).toBeGreaterThan(0);
  const moved = await db.select({ b: schema.bookings, s: schema.sessions }).from(schema.bookings).innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId));
  for (const id of ids) {
    const m = moved.find((x) => x.b.id === id)!;
    expect(m.s.startTime).toBe("12:00");
    expect(m.s.date).toBe(sess.date);
    expect(m.b.status).toBe("confirmed");
    expect(m.b.freeChangeUntil!.getTime()).toBe(m.s.startsAt.getTime()); // free move or full refund until the period starts
  }
  const alerts = await db.select().from(schema.staffAlerts).where(eq(schema.staffAlerts.kind, "schedule_moved"));
  expect(alerts.length).toBe(1);
  const mails = await db.select().from(schema.emailOutbox);
  expect(mails.filter((m) => m.subject.includes("تغيير في موعدك")).length).toBe(3);
  const notices = await db.select().from(schema.scheduleNotices);
  expect(notices.filter((n) => n.kind === "time_changed" && n.informedAt === null).length).toBe(3);
});
