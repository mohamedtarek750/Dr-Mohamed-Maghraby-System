import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { sealPrivate, openPrivate } from "../lib/crypto";
import { fail } from "../lib/errors";

type Actor = { id: string; perms: Set<string> };
export const NOTE_MAX = 2000;

/**
 * A doctor's private note about one visit. Every read and write here is tied to the signed-in person's own id:
 * there is no way to ask for someone else's notes, whatever permissions the asker holds. Nothing about these notes
 * is written to the activity log, and they are not part of any export or of the patient's copy of their data.
 */
export async function saveVisitNote(actor: Actor, bookingId: string, text: string) {
  if (!actor.perms.has("visits.private_note")) fail("forbidden", 403);
  const body = text.trim().slice(0, NOTE_MAX);
  const [b] = await db.select({ id: schema.bookings.id, status: schema.bookings.status }).from(schema.bookings).where(eq(schema.bookings.id, bookingId));
  if (!b) fail("not_found", 404);
  if (b!.status !== "confirmed") fail("invalid_input");
  if (!body) {
    await db.delete(schema.visitNotes).where(and(eq(schema.visitNotes.bookingId, bookingId), eq(schema.visitNotes.authorId, actor.id)));
    return;
  }
  const sealed = sealPrivate(body);
  await db.insert(schema.visitNotes).values({ bookingId, authorId: actor.id, body: sealed })
    .onConflictDoUpdate({ target: [schema.visitNotes.bookingId, schema.visitNotes.authorId], set: { body: sealed, updatedAt: new Date() } });
}

export type MyNote = { bookingId: string; date: string; text: string | null };

/** Every note the signed-in person wrote about this patient's visits, newest visit first. */
export async function myNotesForPatient(actor: Actor, patientId: string): Promise<MyNote[]> {
  if (!actor.perms.has("visits.private_note")) return [];
  const rows = await db.select({ bookingId: schema.visitNotes.bookingId, body: schema.visitNotes.body, date: schema.sessions.date }).from(schema.visitNotes)
    .innerJoin(schema.bookings, eq(schema.bookings.id, schema.visitNotes.bookingId))
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .where(and(eq(schema.visitNotes.authorId, actor.id), eq(schema.bookings.patientId, patientId)))
    .orderBy(desc(schema.sessions.startsAt));
  return rows.map((r) => ({ bookingId: r.bookingId, date: r.date, text: openPrivate(r.body) }));
}

export type DayNotes = Record<string, { mine: string; prev: { date: string; text: string | null } | null }>;

/**
 * For the clinic-day screen: for each of the day's visits, the signed-in person's own note on it (if any) and their
 * note from that patient's latest earlier visit. Empty for anyone who may not keep private notes.
 */
export async function myNotesForVisits(actor: Actor, visits: { id: string; patientId: string }[], date: string): Promise<DayNotes | null> {
  if (!actor.perms.has("visits.private_note")) return null;
  const out: DayNotes = {};
  if (!visits.length) return out;
  const patientIds = [...new Set(visits.map((v) => v.patientId))];
  const rows = await db.select({ bookingId: schema.visitNotes.bookingId, body: schema.visitNotes.body, patientId: schema.bookings.patientId, date: schema.sessions.date }).from(schema.visitNotes)
    .innerJoin(schema.bookings, eq(schema.bookings.id, schema.visitNotes.bookingId))
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .where(and(eq(schema.visitNotes.authorId, actor.id), inArray(schema.bookings.patientId, patientIds), sql`${schema.sessions.date} <= ${date}`))
    .orderBy(desc(schema.sessions.startsAt));
  for (const v of visits) {
    const mine = rows.find((r) => r.bookingId === v.id);
    const prev = rows.find((r) => r.patientId === v.patientId && r.bookingId !== v.id && r.date < date); // newest first
    if (mine || prev) out[v.id] = { mine: mine ? openPrivate(mine.body) ?? "" : "", prev: prev ? { date: prev.date, text: openPrivate(prev.body) } : null };
  }
  return out;
}
