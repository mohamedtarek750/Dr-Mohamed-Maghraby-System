import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "../db";

/** Bookings visible to a patient account (authorisation: account_id = viewer). */
export async function patientBookings(accountId: string) {
  return db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(eq(schema.bookings.accountId, accountId))
    .orderBy(desc(schema.sessions.startsAt));
}

export async function patientBooking(accountId: string, bookingId: string) {
  const [row] = await db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.accountId, accountId)));
  return row ?? null;
}

export async function bookingDetail(bookingId: string) {
  const [row] = await db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles, u: schema.users })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .leftJoin(schema.users, eq(schema.users.id, schema.bookings.accountId))
    .where(eq(schema.bookings.id, bookingId));
  if (!row) return null;
  const events = await db.select({ e: schema.bookingEvents, actor: schema.users.name }).from(schema.bookingEvents)
    .leftJoin(schema.users, eq(schema.users.id, schema.bookingEvents.actorId))
    .where(eq(schema.bookingEvents.bookingId, bookingId)).orderBy(schema.bookingEvents.createdAt);
  const payments = await db.select({ p: schema.payments, by: schema.users.name }).from(schema.payments)
    .leftJoin(schema.users, eq(schema.users.id, schema.payments.recordedBy))
    .where(eq(schema.payments.bookingId, bookingId)).orderBy(schema.payments.createdAt);
  const refunds = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, bookingId));
  const receipts = await db.select().from(schema.documents).where(and(eq(schema.documents.bookingId, bookingId), eq(schema.documents.docType, "receipt")));
  return { ...row, events, payments, refunds, receipts };
}
void inArray;
