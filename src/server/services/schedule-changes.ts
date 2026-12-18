import { and, asc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { siteChanged } from "../lib/site-cache";
import { db, schema, type DbOrTx } from "../db";
import { fail } from "../lib/errors";
import { audit } from "../lib/audit";
import { addDays, cairoDate, cairoToUtc, fmtDate, fmtTime12 } from "../lib/time";
import { isDate, isRestDay, isRestWeek, isSaturday, nextRestWeeks, weekStart, withNewCycle, type CycleSpec, type RestCycle } from "../lib/rest-cycle";
import { affectedBookings, ensureSessions, forgetSessionsMemo, hasNewBookings, lockSessions, restOpeners, sessionsWithCounts, takenSeats } from "./schedule";
import { getSetting, setSetting } from "./settings";
import { notifyBooking } from "./notify";
import type { NoticeSlot } from "../db/schema";

type Actor = { id: string; perms: Set<string> };
function need(a: Actor, p: string) { if (!a.perms.has(p)) fail("forbidden", 403); }

type Affected = Awaited<ReturnType<typeof affectedBookings>>;
const listOf = (list: Affected) => list.map((x) => ({ id: x.booking.id, code: x.booking.code, name: x.patient.fullName, phone: x.patient.phone, date: x.session.date, startTime: x.session.startTime, endTime: x.session.endTime, branchId: x.session.branchId, status: x.booking.status }));
/** B2: a change that would leave bookings without a period is refused until each one is moved or cancelled with a full refund. */
function blockAffected(list: Affected, extra: Record<string, unknown> = {}) {
  if (list.length) fail("affected_bookings", 409, { count: list.length, bookings: listOf(list), ...extra });
}

/* ================================================================== */
/* "Must inform" list (Confirmation calls screen)                     */
/* ================================================================== */
export async function slotOf(tx: DbOrTx, sessionId: string): Promise<NoticeSlot> {
  const [r] = await tx.select({ s: schema.sessions, br: schema.branches }).from(schema.sessions)
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId)).where(eq(schema.sessions.id, sessionId));
  return { date: r.s.date, startTime: r.s.startTime, endTime: r.s.endTime, branchAr: r.br.nameAr, branchEn: r.br.nameEn };
}

export async function addNotice(tx: DbOrTx, bookingId: string, kind: "time_changed" | "moved" | "cancelled", before: NoticeSlot, after: NoticeSlot | null) {
  // one open notice per booking: a second change keeps the first "before" and the latest "after"
  const [open] = await tx.select().from(schema.scheduleNotices).where(and(eq(schema.scheduleNotices.bookingId, bookingId), isNull(schema.scheduleNotices.informedAt)));
  if (open) await tx.update(schema.scheduleNotices).set({ kind, after, createdAt: new Date() }).where(eq(schema.scheduleNotices.id, open.id));
  else await tx.insert(schema.scheduleNotices).values({ bookingId, kind, before, after });
}

/** The pre-filled WhatsApp message (Arabic) with the old and the new details. */
export function informMessage(n: { kind: string; name: string; before: NoticeSlot; after: NoticeSlot | null; code: string }) {
  const when = (x: NoticeSlot) => `${fmtDate(x.date, "ar")} من ${fmtTime12(x.startTime, "ar")} إلى ${fmtTime12(x.endTime, "ar")} — ${x.branchAr}`;
  const hello = `مرحبًا ${n.name}، معك فريق عيادات د. محمد مغربي بخصوص حجزك رقم ${n.code}.`;
  if (n.kind === "cancelled" || !n.after) return `${hello}\nنعتذر، تم إلغاء موعدك (${when(n.before)}) بسبب تغيير في مواعيد العيادة، وسيُرد إليك المبلغ المدفوع كاملًا. يسعدنا حجز موعد آخر لك في أي وقت.`;
  const free = n.kind === "time_changed" ? "\nإن لم يناسبك الموعد الجديد يمكنك نقله مرة واحدة مجانًا من صفحة حجوزاتك على الموقع، أو إلغاؤه واسترداد المبلغ كاملًا بالتواصل معنا على واتساب، حتى بداية الموعد." : "";
  return `${hello}\nتم تغيير موعدك:\nالموعد السابق: ${when(n.before)}\nالموعد الجديد: ${when(n.after)}${free}`;
}

export async function mustInformList() {
  const rows = await db.select({ n: schema.scheduleNotices, b: schema.bookings, p: schema.patientProfiles })
    .from(schema.scheduleNotices)
    .innerJoin(schema.bookings, eq(schema.bookings.id, schema.scheduleNotices.bookingId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(isNull(schema.scheduleNotices.informedAt)).orderBy(asc(schema.scheduleNotices.createdAt));
  return rows.map(({ n, b, p }) => ({
    id: n.id, bookingId: b.id, code: b.code, name: p.fullName, phone: p.phone, kind: n.kind, before: n.before, after: n.after, createdAt: n.createdAt,
    message: informMessage({ kind: n.kind, name: p.fullName, before: n.before, after: n.after, code: b.code }),
  }));
}

export async function markInformed(a: Actor, noticeId: string) {
  need(a, "bookings.set_call_status");
  const [n] = await db.update(schema.scheduleNotices).set({ informedAt: new Date(), informedBy: a.id })
    .where(and(eq(schema.scheduleNotices.id, noticeId), isNull(schema.scheduleNotices.informedAt))).returning();
  if (!n) fail("not_found", 404);
  await audit(a.id, "booking.patient_informed", "booking", n!.bookingId, { kind: n!.kind });
}

/* ================================================================== */
/* A. Rest-week cycle                                                 */
/* ================================================================== */
/**
 * Bookings that a new cycle would leave inside a rest day. One-off periods added for that day are fine; a merge or a
 * one-day time change of the usual periods is not (it closes with the usual periods).
 */
async function bookingsOnRestDays(next: RestCycle, tx: DbOrTx = db) {
  const ids = await periodsOnRestDays(next, tx, true);
  return affectedBookings(ids, tx);
}

/** Upcoming open periods that would fall inside a rest day of this cycle (only those with a booking, if asked). */
async function periodsOnRestDays(next: RestCycle, tx: DbOrTx, bookedOnly: boolean) {
  const today = cairoDate();
  const rows = await tx.select({ id: schema.sessions.id, date: schema.sessions.date, exceptionId: schema.sessions.exceptionId }).from(schema.sessions)
    .where(and(gte(schema.sessions.date, today), eq(schema.sessions.status, "open"), gte(schema.sessions.startsAt, new Date()),
      bookedOnly ? sql`exists (select 1 from bookings b where b.session_id = ${schema.sessions.id})` : undefined));
  const openers = await restOpeners(tx, rows.map((s) => s.exceptionId));
  return rows.filter((s) => isRestDay(next, s.date) && !(s.exceptionId && openers.has(s.exceptionId))).map((s) => s.id);
}

async function applyCycle(a: Actor, before: RestCycle, next: RestCycle, action: string, data: Record<string, unknown>) {
  blockAffected(await bookingsOnRestDays(next));
  await db.transaction(async (tx) => {
    // lock every period the new rest days close and look again: a booking taken in one of them while this was being
    // checked is caught here (and any booking after the save reads the new rest days)
    await lockSessions(tx, await periodsOnRestDays(next, tx, false));
    blockAffected(await bookingsOnRestDays(next, tx));
    await setSetting("restCycle", next, tx);
  });
  await audit(a.id, `schedule.${action}`, "settings", "restCycle", { ...data, before: { ...before, past: undefined }, after: { ...next, past: undefined } });
  const p = await getSetting("policy"); const today = cairoDate();
  // the new rest days lose their (unbooked) periods now; days that are no longer rest get theirs back
  forgetSessionsMemo(); await ensureSessions(today, addDays(today, p.bookingWindowDays));
  await siteChanged();
  return { next: nextRestWeeks(next, today, 6) };
}

export async function restCycleView() {
  const c = await getSetting("restCycle");
  const today = cairoDate();
  return { cycle: c, upcoming: nextRestWeeks(c, today, 6), today };
}

/** What the next six rest weeks would be with these settings (shown before saving). */
export async function previewRestCycle(spec: CycleSpec) {
  const c = await getSetting("restCycle");
  const today = cairoDate();
  const next = withNewCycle(c, spec, today);
  return { upcoming: nextRestWeeks(next, today, 6), affected: listOf(await bookingsOnRestDays(next)) };
}

export async function saveRestCycle(a: Actor, spec: CycleSpec) {
  need(a, "schedule.manage");
  if (!Number.isInteger(spec.workingWeeks) || !Number.isInteger(spec.restWeeks) || spec.workingWeeks < 1 || spec.restWeeks < 1 || spec.workingWeeks > 12 || spec.restWeeks > 4) fail("invalid_input");
  if (spec.enabled && !isSaturday(spec.anchor)) fail("anchor_not_saturday");
  if (spec.anchor && !isDate(spec.anchor)) fail("invalid_input");
  const c = await getSetting("restCycle");
  return applyCycle(a, c, withNewCycle(c, spec, cairoDate()), "rest_cycle_saved", { spec });
}

/** Move one rest week (the Saturday it starts) to another week, without changing the cycle. */
export async function moveRestWeek(a: Actor, from: string, to: string) {
  need(a, "schedule.manage_exceptions");
  const c = await getSetting("restCycle");
  const thisWeek = weekStart(cairoDate());
  if (!isSaturday(from) || !isSaturday(to) || from === to) fail("invalid_input");
  if (from < thisWeek || to < thisWeek) fail("past_date");
  if (!isRestWeek(c, from)) fail("not_rest_week");
  if (isRestWeek(c, to)) fail("already_rest_week");
  const moved = [...c.moved];
  const i = moved.findIndex((m) => m.to === from); // a week that was already moved once: move it again
  if (i >= 0) { if (moved[i].from === to) moved.splice(i, 1); else moved[i] = { from: moved[i].from, to }; }
  else moved.push({ from, to });
  return applyCycle(a, c, { ...c, moved, skipped: c.skipped.filter((d) => d !== to) }, "rest_week_moved", { from, to });
}

/** Skip one rest week (the doctor works it), or bring a skipped one back. */
export async function skipRestWeek(a: Actor, saturday: string, skip = true) {
  need(a, "schedule.manage_exceptions");
  const c = await getSetting("restCycle");
  if (!isSaturday(saturday)) fail("invalid_input");
  if (saturday < weekStart(cairoDate())) fail("past_date");
  let next: RestCycle;
  if (skip) {
    if (!isRestWeek(c, saturday)) fail("not_rest_week");
    const m = c.moved.find((x) => x.to === saturday);
    // a moved week is skipped by undoing the move and skipping the week it came from
    next = m ? { ...c, moved: c.moved.filter((x) => x !== m), skipped: [...new Set([...c.skipped, m.from])] } : { ...c, skipped: [...new Set([...c.skipped, saturday])] };
  } else next = { ...c, skipped: c.skipped.filter((d) => d !== saturday) };
  return applyCycle(a, c, next, skip ? "rest_week_skipped" : "rest_week_unskipped", { saturday });
}

/** A single closed date for every branch, outside the cycle. */
export async function setRestClosedDate(a: Actor, date: string, closed = true) {
  need(a, "schedule.manage_exceptions");
  if (!isDate(date)) fail("invalid_input");
  if (closed && date < cairoDate()) fail("past_date");
  const c = await getSetting("restCycle");
  const closedDates = closed ? [...new Set([...c.closedDates, date])].sort() : c.closedDates.filter((d) => d !== date);
  return applyCycle(a, c, { ...c, closedDates: closedDates.filter((d) => d >= addDays(cairoDate(), -400)) }, closed ? "closed_date_added" : "closed_date_removed", { date });
}

/** Dashboard: which of these dates are rest days ("أسبوع راحة") or separately closed dates. */
export async function restLabels(from: string, to: string) {
  const c = await getSetting("restCycle");
  const out: Record<string, "rest_week" | "closed_date"> = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (c.closedDates.includes(d)) out[d] = "closed_date";
    else if (isRestDay(c, d)) out[d] = "rest_week";
  }
  return out;
}

/** The days, from today on, on which a branch has a period that can still take bookings (rest weeks and closed days left out). */
export async function workingDays(branchId: string, ahead = 62, now = new Date()) {
  const from = cairoDate(now), to = addDays(from, ahead);
  await ensureSessions(from, to, [branchId]);
  const all = (await sessionsWithCounts({ from, to, branchId })).filter((x) => new Date(x.endsAt) > now);
  const rest = await restLabels(from, to);
  const openers = await restOpeners(db, all.filter((x) => rest[x.date]).map((x) => x.exceptionId));
  return [...new Set(all.filter((x) => !rest[x.date] || (!!x.exceptionId && openers.has(x.exceptionId))).map((x) => x.date))].sort();
}

/* ================================================================== */
/* B. Editing a weekly period                                         */
/* ================================================================== */
export type TemplateInput = { startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number; defaultMeetingLink?: string | null; active: boolean };
export type TemplateEditOpts = {
  /** first date the change applies to (default today); earlier dates keep the period as it was */
  effectiveFrom?: string;
  /** future dates that already have bookings: apply the change to them, or leave them as they were */
  bookedDates?: "apply" | "keep";
  /** @deprecated kept for older callers: same as bookedDates "apply" */
  moveBookings?: boolean;
};
export type TemplateEditResult = { moved?: number; kept?: number; warnings?: { date: string; startTime: string; booked: number; capacity: number }[] };

export async function updateTemplate(a: Actor, id: string, input: TemplateInput, opts: TemplateEditOpts = {}): Promise<TemplateEditResult> {
  need(a, "schedule.manage");
  if (input.startTime >= input.endTime) fail("invalid_input");
  const [t] = await db.select().from(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.id, id));
  if (!t) fail("not_found", 404);
  const today = cairoDate();
  if (opts.effectiveFrom && !isDate(opts.effectiveFrom)) fail("invalid_input");
  const from = opts.effectiveFrom && opts.effectiveFrom > today ? opts.effectiveFrom : today;
  const choice = opts.bookedDates ?? (opts.moveBookings ? "apply" : undefined);
  const timeChanged = t!.startTime !== input.startTime || t!.endTime !== input.endTime;
  const switchedOff = !input.active && t!.active;

  const future = (await db.select().from(schema.sessions).where(and(eq(schema.sessions.templateId, id), gte(schema.sessions.startsAt, new Date()), eq(schema.sessions.status, "open"))))
    .filter((s) => s.date >= from);
  let booked = await affectedBookings(future.map((s) => s.id));
  const bookedIn = (sid: string) => booked.filter((x) => x.session.id === sid);
  const lowered = (s: typeof future[number]) => {
    const here = bookedIn(s.id);
    return here.filter((x) => x.booking.visitType === "regular").length > input.capacityRegular || here.filter((x) => x.booking.visitType === "urgent").length > input.capacityUrgent;
  };
  const touchesBooked = booked.length > 0 && (timeChanged || switchedOff || future.some(lowered));

  // B4: dates that already have bookings — ask whether the change applies to them or they stay as they were
  if (touchesBooked && !choice) {
    const dates = [...new Map(booked.map((x) => [x.session.id, { date: x.session.date, startTime: x.session.startTime, endTime: x.session.endTime, count: bookedIn(x.session.id).length }])).values()]
      .sort((p, q) => p.date.localeCompare(q.date));
    fail("affected_bookings", 409, { needsChoice: true, effectiveFrom: from, dates, count: booked.length, bookings: listOf(booked) });
  }
  // B2: the period is removed and its booked dates are to follow: every booking must be moved or cancelled first
  if (touchesBooked && choice === "apply" && !input.active) blockAffected(booked, { effectiveFrom: from });

  const keep = touchesBooked && choice === "keep";
  const warnings: NonNullable<TemplateEditResult["warnings"]> = [];
  const moved: { bookingId: string; before: NoticeSlot; after: NoticeSlot }[] = [];
  let kept = 0;
  await db.transaction(async (tx) => {
    // lock the upcoming periods of this weekly period and look at their bookings again: one taken, moved or cancelled
    // while this was being checked would otherwise be missed by the choice above (staff simply save again)
    await lockSessions(tx, future.map((s) => s.id));
    const fresh = await affectedBookings(future.map((s) => s.id), tx);
    if (hasNewBookings(booked, fresh)) fail("bookings_changed", 409);
    booked = fresh; // a hold that ran out meanwhile is simply left out
    // effective from a later date: the old row ends the day before, a new row carries the change from that date
    let targetId = id;
    // only the editable fields (callers may pass a whole row)
    const fields = { startTime: input.startTime, endTime: input.endTime, capacityRegular: input.capacityRegular, capacityUrgent: input.capacityUrgent, defaultMeetingLink: input.defaultMeetingLink ?? null, active: input.active };
    if (from > today) {
      await tx.update(schema.scheduleTemplates).set({ validTo: addDays(from, -1) }).where(eq(schema.scheduleTemplates.id, id));
      const [n] = await tx.insert(schema.scheduleTemplates).values({ branchId: t!.branchId, weekday: t!.weekday, ...fields, validFrom: from, validTo: t!.validTo }).returning();
      targetId = n.id;
      // dates from then on that keep or leave out this weekly period follow it to the new row
      await tx.update(schema.scheduleExceptions).set({ templateId: targetId })
        .where(and(eq(schema.scheduleExceptions.templateId, id), inArray(schema.scheduleExceptions.kind, ["keep", "removed"]), gte(schema.scheduleExceptions.date, from)));
    } else await tx.update(schema.scheduleTemplates).set(fields).where(eq(schema.scheduleTemplates.id, id));
    const [br] = await tx.select().from(schema.branches).where(eq(schema.branches.id, t!.branchId));

    for (const s of future) {
      const here = bookedIn(s.id);
      const anyBooking = async () => (await tx.select({ id: schema.bookings.id }).from(schema.bookings).where(sql`${schema.bookings.sessionId} = ${s.id} or ${schema.bookings.pendingSessionId} = ${s.id}`).limit(1)).length > 0;
      if (here.length && keep) {
        // this date stays exactly as it was
        await tx.insert(schema.scheduleExceptions).values({ branchId: s.branchId, date: s.date, kind: "keep", templateId: targetId, startTime: s.startTime, endTime: s.endTime,
          capacityRegular: s.capacityRegular, capacityUrgent: s.capacityUrgent, reason: "left_unchanged_on_edit" });
        kept++; continue;
      }
      if (!input.active || timeChanged) {
        if (here.length && timeChanged && input.active) {
          moved.push(...(await moveWithPeriod(tx, s, here, input, targetId, br, warnings)));
          continue;
        }
        // nobody (still) booked: drop it; it comes back at the new time from the weekly schedule
        if (await anyBooking()) await tx.update(schema.sessions).set({ status: "cancelled" }).where(eq(schema.sessions.id, s.id));
        else await tx.delete(schema.sessions).where(eq(schema.sessions.id, s.id));
        continue;
      }
      // same times: places and default link follow the edit (a per-date capacity override stays)
      const [ov] = await tx.select({ id: schema.scheduleExceptions.id }).from(schema.scheduleExceptions)
        .where(and(eq(schema.scheduleExceptions.branchId, s.branchId), eq(schema.scheduleExceptions.date, s.date), eq(schema.scheduleExceptions.kind, "capacity"), eq(schema.scheduleExceptions.startTime, s.startTime))).limit(1);
      await tx.update(schema.sessions).set({ ...(ov ? {} : { capacityRegular: input.capacityRegular, capacityUrgent: input.capacityUrgent }), meetingLink: input.defaultMeetingLink ?? null, templateId: targetId })
        .where(eq(schema.sessions.id, s.id));
      // B3: fewer places than patients booked: everyone keeps their place, no new bookings, and a warning
      if (!ov && here.length && lowered(s)) warnings.push({ date: s.date, startTime: s.startTime, booked: here.length, capacity: input.capacityRegular + input.capacityUrgent });
    }
    if (moved.length) {
      await tx.insert(schema.staffAlerts).values({
        kind: "schedule_moved",
        message: `تم تغيير موعد فترة ${br?.nameAr ?? ""} (${t!.startTime}–${t!.endTime} ← ${input.startTime}–${input.endTime}) ونقل ${moved.length} مريض معها. وصل كل مريض بريد بالموعد الجديد، وهم في قائمة «يجب الإبلاغ» في شاشة مكالمات التأكيد.`,
      });
    }
  });
  await audit(a.id, moved.length ? "schedule.template_moved_with_bookings" : "schedule.template_updated", "template", id, { before: t, after: input, effectiveFrom: from, bookedDates: choice, moved: moved.length, kept, warnings: warnings.length });
  for (const m of moved) {
    await notifyBooking(m.bookingId, "schedule_changed", {
      note: `غيّرت العيادة موعد الفترة من ${fmtTime12(m.before.startTime, "ar")} إلى ${fmtTime12(m.after.startTime, "ar")} في نفس اليوم، ونُقل حجزك معها. إن لم يناسبك الموعد الجديد يمكنك نقله مرة واحدة مجانًا من صفحة حجوزاتك، أو إلغاؤه واسترداد المبلغ كاملًا بالتواصل معنا على واتساب، حتى بداية الموعد. / The clinic changed this period from ${fmtTime12(m.before.startTime, "en")} to ${fmtTime12(m.after.startTime, "en")} on the same day and your booking moved with it. If the new time does not suit you, you can move it once for free from your bookings page, or contact us on WhatsApp to cancel it for a full refund, until the appointment starts.`,
    });
  }
  if (moved.length) await (await import("./admin")).notifyStaffScheduleMove(moved.map((m) => m.bookingId), `${t!.startTime}–${t!.endTime}`, `${input.startTime}–${input.endTime}`);
  {
    // the doctor's optional alert: what the weekly period was and what it is now
    const O = await import("./owner-alerts");
    const placesChanged = t!.capacityRegular !== input.capacityRegular || t!.capacityUrgent !== input.capacityUrgent;
    if (switchedOff || timeChanged || placesChanged) await O.alertScheduleChange(a.id, {
      what: switchedOff ? "إيقاف فترة أسبوعية" : timeChanged && placesChanged ? "تغيير موعد فترة أسبوعية وعدد أماكنها" : timeChanged ? "تغيير موعد فترة أسبوعية" : "تغيير عدد أماكن فترة أسبوعية",
      branchId: t!.branchId, day: `كل ${O.dayName(t!.weekday)}، ابتداءً من ${fmtDate(from, "ar")}`,
      was: O.span(t!.startTime, t!.endTime), now: switchedOff ? "موقوفة" : O.span(input.startTime, input.endTime),
      placesWas: placesChanged ? O.places(t!.capacityRegular, t!.capacityUrgent) : undefined, placesNow: placesChanged && !switchedOff ? O.places(input.capacityRegular, input.capacityUrgent) : undefined,
      moved: moved.length,
    });
  }
  const p = await getSetting("policy");
  forgetSessionsMemo(); await ensureSessions(today, addDays(today, p.bookingWindowDays), [t!.branchId]);
  await siteChanged();
  if (!timeChanged && input.active && (input.capacityRegular > t!.capacityRegular || input.capacityUrgent > t!.capacityUrgent)) {
    const { notifyWaitlist } = await import("./waitlist");
    for (const s of future) await notifyWaitlist(s.id); // more places in every upcoming period of this template
  }
  return { ...(moved.length ? { moved: moved.length } : {}), ...(kept ? { kept } : {}), ...(warnings.length ? { warnings } : {}) };
}

/**
 * B1: the period's time changed on a date that has bookings: the bookings move with it (same date).
 * Each patient gets one free move or a full-refund cancel until the period starts, and is put on the "Must inform" list.
 */
async function moveWithPeriod(
  tx: DbOrTx, s: typeof schema.sessions.$inferSelect, here: Affected, input: TemplateInput, templateId: string,
  br: typeof schema.branches.$inferSelect | undefined, warnings: NonNullable<TemplateEditResult["warnings"]>,
) {
  const before: NoticeSlot = { date: s.date, startTime: s.startTime, endTime: s.endTime, branchAr: br?.nameAr ?? "", branchEn: br?.nameEn ?? "" };
  let [target] = await tx.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, s.branchId), eq(schema.sessions.date, s.date), eq(schema.sessions.startTime, input.startTime)));
  if (target && target.id === s.id) target = undefined as never;
  if (target && target.status === "emergency") fail("invalid_input");
  if (target && target.status !== "open") {
    [target] = await tx.update(schema.sessions).set({ status: "open", endTime: input.endTime, endsAt: cairoToUtc(s.date, input.endTime), capacityRegular: input.capacityRegular, capacityUrgent: input.capacityUrgent, templateId, exceptionId: null })
      .where(eq(schema.sessions.id, target.id)).returning();
  }
  if (!target) {
    [target] = await tx.insert(schema.sessions).values({
      branchId: s.branchId, date: s.date, startTime: input.startTime, endTime: input.endTime,
      startsAt: cairoToUtc(s.date, input.startTime), endsAt: cairoToUtc(s.date, input.endTime),
      capacityRegular: input.capacityRegular, capacityUrgent: input.capacityUrgent, templateId, meetingLink: s.meetingLink,
    }).returning();
  }
  const after: NoticeSlot = { ...before, startTime: input.startTime, endTime: input.endTime };
  const out: { bookingId: string; before: NoticeSlot; after: NoticeSlot }[] = [];
  for (const x of here) {
    await tx.update(schema.bookings).set({ sessionId: target.id, callStatus: "not_called", freeChangeUntil: target.startsAt }).where(eq(schema.bookings.id, x.booking.id));
    await tx.insert(schema.bookingEvents).values({ bookingId: x.booking.id, type: "moved_by_schedule_change", data: { from: `${s.startTime}-${s.endTime}`, to: `${input.startTime}-${input.endTime}`, date: s.date } });
    await addNotice(tx, x.booking.id, "time_changed", before, after);
    out.push({ bookingId: x.booking.id, before, after });
  }
  await tx.update(schema.bookings).set({ pendingSessionId: target.id }).where(eq(schema.bookings.pendingSessionId, s.id));
  const [left] = await tx.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.sessionId, s.id)).limit(1);
  if (left) await tx.update(schema.sessions).set({ status: "cancelled" }).where(eq(schema.sessions.id, s.id));
  else await tx.delete(schema.sessions).where(eq(schema.sessions.id, s.id));
  // B3 after the move: more patients than places keeps everyone, takes no new bookings, and warns
  const r = await takenSeats(tx as never, target.id, "regular"), u = await takenSeats(tx as never, target.id, "urgent");
  if (r > target.capacityRegular || u > target.capacityUrgent) warnings.push({ date: s.date, startTime: input.startTime, booked: r + u, capacity: target.capacityRegular + target.capacityUrgent });
  return out;
}

/** Template rows still in force today or later (a row ended by an "effective from" edit drops out once its last day passes). */
export async function currentTemplates(branchIds?: string[]) {
  const today = cairoDate();
  return db.select().from(schema.scheduleTemplates)
    .where(and(branchIds ? inArray(schema.scheduleTemplates.branchId, branchIds) : undefined, sql`(${schema.scheduleTemplates.validTo} is null or ${schema.scheduleTemplates.validTo} >= ${today})`));
}

/* ================================================================== */
/* Merging a day's periods into one                                   */
/* ================================================================== */
export type MergeInput = { branchId: string; date: string; sessionIds: string[]; startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number };

/**
 * On one date only, two or more periods become one period (e.g. 15:00–16:30 and 16:30–18:00 become 15:00–18:00).
 * Everybody booked in them moves to the new period, gets an e-mail, goes on the "Must inform" list and may move once
 * for free or cancel for a full refund until the period starts. The old periods stay closed on that date only.
 */
/**
 * One date only: a period runs at another time (or with other places) that day, the weekly schedule stays as it is.
 * The same mechanics as joining periods, with a single period: everyone booked moves with it and is told.
 */
export async function changePeriodForDay(a: Actor, input: Omit<MergeInput, "sessionIds"> & { sessionId: string }) {
  const [src] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, input.sessionId));
  if (!src) fail("not_found", 404);
  if (src!.startTime === input.startTime && src!.endTime === input.endTime) fail("same_time");
  return mergePeriods(a, { ...input, sessionIds: [input.sessionId] }, { single: true });
}

export async function mergePeriods(a: Actor, input: MergeInput, opts: { single?: boolean } = {}) {
  need(a, "schedule.manage_exceptions");
  const ids = [...new Set(input.sessionIds)];
  if (opts.single ? ids.length !== 1 : ids.length < 2) fail("merge_needs_two");
  const why = opts.single ? "day_change" : "merged";
  if (!isDate(input.date) || input.startTime >= input.endTime) fail("invalid_input");
  if (input.date < cairoDate()) fail("past_date");
  const startsAt = cairoToUtc(input.date, input.startTime), endsAt = cairoToUtc(input.date, input.endTime);
  if (startsAt <= new Date()) fail("past_date");

  const sources = await db.select().from(schema.sessions).where(inArray(schema.sessions.id, ids));
  if (sources.length !== ids.length || sources.some((s) => s.branchId !== input.branchId || s.date !== input.date)) fail("not_found", 404);
  if (sources.some((s) => s.status !== "open" || s.startsAt <= new Date())) fail("merge_period_started");
  sources.sort((p, q) => p.startTime.localeCompare(q.startTime));

  // the new period must not run into another period of that day that is not part of the merge
  const others = (await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, input.branchId), eq(schema.sessions.date, input.date), eq(schema.sessions.status, "open"))))
    .filter((s) => !ids.includes(s.id) && s.startTime < input.endTime && input.startTime < s.endTime);
  if (others.length) fail("period_overlap", 409, { periods: others.map((s) => ({ startTime: s.startTime, endTime: s.endTime })) });

  // enough places for everybody already booked (and anyone holding a place while moving here)
  let bookedR = 0, bookedU = 0;
  for (const s of sources) { bookedR += await takenSeats(db, s.id, "regular"); bookedU += await takenSeats(db, s.id, "urgent"); }
  if (input.capacityRegular < bookedR || input.capacityUrgent < bookedU) fail("merge_capacity_short", 409, { regular: bookedR, urgent: bookedU });

  let booked = await affectedBookings(ids);
  // a merge (or one-day time change) of one-off periods only keeps opening the day as they did; one of the usual
  // periods only rearranges them and closes with them if the date is or becomes a rest day
  const openers = await restOpeners(db, sources.map((s) => s.exceptionId));
  const fromOneOffs = sources.every((s) => !s.templateId && !!s.exceptionId && openers.has(s.exceptionId));
  const reason = fromOneOffs ? `${why}_extra` : why;
  const [br] = await db.select().from(schema.branches).where(eq(schema.branches.id, input.branchId));
  const slot = (s: { startTime: string; endTime: string }): NoticeSlot => ({ date: input.date, startTime: s.startTime, endTime: s.endTime, branchAr: br?.nameAr ?? "", branchEn: br?.nameEn ?? "" });
  const after = slot(input);
  const label = (list: { startTime: string; endTime: string }[]) => list.map((s) => `${s.startTime}–${s.endTime}`).join(" + ");
  const moved: { bookingId: string; before: NoticeSlot }[] = [];
  let targetId = "";

  await db.transaction(async (tx) => {
    // lock the periods being joined and look at their bookings again: a booking, move or cancel that landed while this
    // was being checked must not be left behind in a period that is closing (staff simply save again)
    await lockSessions(tx, ids);
    const still = await tx.select({ id: schema.sessions.id, status: schema.sessions.status }).from(schema.sessions).where(inArray(schema.sessions.id, ids));
    if (still.length !== ids.length || still.some((s) => s.status !== "open")) fail("bookings_changed", 409);
    const fresh = await affectedBookings(ids, tx);
    if (hasNewBookings(booked, fresh)) fail("bookings_changed", 409);
    booked = fresh; // a hold that ran out meanwhile is simply left out
    let r = 0, u = 0;
    for (const s of sources) { r += await takenSeats(tx as never, s.id, "regular"); u += await takenSeats(tx as never, s.id, "urgent"); }
    if (input.capacityRegular < r || input.capacityUrgent < u) fail("merge_capacity_short", 409, { regular: r, urgent: u });
    const [ex] = await tx.insert(schema.scheduleExceptions).values({ branchId: input.branchId, date: input.date, kind: "extra", startTime: input.startTime, endTime: input.endTime,
      capacityRegular: input.capacityRegular, capacityUrgent: input.capacityUrgent, reason }).returning();
    const fields = { status: "open", startTime: input.startTime, endTime: input.endTime, startsAt, endsAt, capacityRegular: input.capacityRegular, capacityUrgent: input.capacityUrgent,
      templateId: null, exceptionId: ex.id, meetingLink: sources.find((s) => s.meetingLink)?.meetingLink ?? null };
    // a merged period that starts when one of the old ones started takes over that row (one period per start time)
    const reuse = sources.find((s) => s.startTime === input.startTime);
    let [target] = reuse ? [reuse] : await tx.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, input.branchId), eq(schema.sessions.date, input.date), eq(schema.sessions.startTime, input.startTime)));
    if (target && !reuse && target.status === "emergency") fail("period_overlap", 409);
    if (target) [target] = await tx.update(schema.sessions).set(fields).where(eq(schema.sessions.id, target.id)).returning();
    else [target] = await tx.insert(schema.sessions).values({ branchId: input.branchId, date: input.date, ...fields }).returning();
    targetId = target.id;

    for (const s of sources) {
      // the old period does not come back on this date: its weekly period is left out, its one-off period is removed
      if (s.templateId) {
        await tx.insert(schema.scheduleExceptions).values({ branchId: s.branchId, date: s.date, kind: "removed", templateId: s.templateId, startTime: s.startTime, endTime: s.endTime, reason: why });
        await tx.delete(schema.scheduleExceptions).where(and(eq(schema.scheduleExceptions.branchId, s.branchId), eq(schema.scheduleExceptions.date, s.date), eq(schema.scheduleExceptions.kind, "keep"), eq(schema.scheduleExceptions.templateId, s.templateId)));
      }
      if (s.exceptionId) await tx.delete(schema.scheduleExceptions).where(and(eq(schema.scheduleExceptions.id, s.exceptionId), eq(schema.scheduleExceptions.kind, "extra")));
      for (const x of booked.filter((x) => x.session.id === s.id)) {
        await tx.update(schema.bookings).set({ sessionId: target.id, callStatus: "not_called", freeChangeUntil: target.startsAt }).where(eq(schema.bookings.id, x.booking.id));
        await tx.insert(schema.bookingEvents).values({ bookingId: x.booking.id, type: "moved_by_schedule_change", data: { from: `${s.startTime}-${s.endTime}`, to: `${input.startTime}-${input.endTime}`, date: s.date, merged: !opts.single } });
        await addNotice(tx, x.booking.id, "time_changed", slot(s), after);
        moved.push({ bookingId: x.booking.id, before: slot(s) });
      }
      if (s.id === target.id) continue;
      await tx.update(schema.bookings).set({ pendingSessionId: target.id }).where(eq(schema.bookings.pendingSessionId, s.id));
      // whoever waits for a place in an old period now waits for the merged one (once per e-mail)
      await tx.execute(sql`delete from waitlist w where w.session_id = ${s.id} and exists (select 1 from waitlist w2 where w2.email = w.email and w2.session_id = ${target.id})`);
      await tx.update(schema.waitlist).set({ sessionId: target.id }).where(eq(schema.waitlist.sessionId, s.id));
      const [left] = await tx.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.sessionId, s.id)).limit(1);
      if (left) await tx.update(schema.sessions).set({ status: "cancelled" }).where(eq(schema.sessions.id, s.id));
      else await tx.delete(schema.sessions).where(eq(schema.sessions.id, s.id));
    }
    if (moved.length) {
      await tx.insert(schema.staffAlerts).values({
        kind: "schedule_moved",
        message: opts.single
          ? `تغيّر وقت فترة ${br?.nameAr ?? ""} يوم ${fmtDate(input.date, "ar")} وحده من ${label(sources)} إلى ${input.startTime}–${input.endTime}، وانتقل معها ${moved.length} مريض. وصل كل مريض بريد بالموعد الجديد، وهم في قائمة «يجب الإبلاغ» في شاشة مكالمات التأكيد.`
          : `تم دمج فترات ${br?.nameAr ?? ""} يوم ${fmtDate(input.date, "ar")} (${label(sources)}) في فترة واحدة ${input.startTime}–${input.endTime}، ونُقل ${moved.length} مريض إليها. وصل كل مريض بريد بالموعد الجديد، وهم في قائمة «يجب الإبلاغ» في شاشة مكالمات التأكيد.`,
      });
    }
  });
  await audit(a.id, opts.single ? "schedule.period_changed_for_day" : "schedule.periods_merged", "branch", input.branchId, { date: input.date, from: sources.map((s) => ({ id: s.id, startTime: s.startTime, endTime: s.endTime })), to: { startTime: input.startTime, endTime: input.endTime, capacityRegular: input.capacityRegular, capacityUrgent: input.capacityUrgent }, moved: moved.length });
  for (const m of moved) {
    await notifyBooking(m.bookingId, "schedule_changed", {
      note: `دمجت العيادة فترات يوم ${fmtDate(input.date, "ar")} في فترة واحدة من ${fmtTime12(input.startTime, "ar")} إلى ${fmtTime12(input.endTime, "ar")}، ونُقل حجزك إليها (كان من ${fmtTime12(m.before.startTime, "ar")} إلى ${fmtTime12(m.before.endTime, "ar")}). إن لم يناسبك الموعد الجديد يمكنك نقله مرة واحدة مجانًا من صفحة حجوزاتك، أو إلغاؤه واسترداد المبلغ كاملًا بالتواصل معنا على واتساب، حتى بداية الموعد. / The clinic joined the periods of ${fmtDate(input.date, "en")} into one period from ${fmtTime12(input.startTime, "en")} to ${fmtTime12(input.endTime, "en")} and your booking moved to it (it was ${fmtTime12(m.before.startTime, "en")} – ${fmtTime12(m.before.endTime, "en")}). If the new time does not suit you, you can move it once for free from your bookings page, or contact us on WhatsApp to cancel it for a full refund, until the appointment starts.`,
    });
  }
  if (moved.length) await (await import("./admin")).notifyStaffScheduleMove(moved.map((m) => m.bookingId), label(sources), `${input.startTime}–${input.endTime}`);
  {
    const O = await import("./owner-alerts");
    await O.alertScheduleChange(a.id, {
      what: opts.single ? "تغيير موعد فترة ليوم واحد" : "دمج فترات في يوم واحد", branchId: input.branchId, day: fmtDate(input.date, "ar"),
      was: sources.map((s) => O.span(s.startTime, s.endTime)).join(" و "), now: O.span(input.startTime, input.endTime),
      placesNow: O.places(input.capacityRegular, input.capacityUrgent), moved: moved.length,
    });
  }
  forgetSessionsMemo(); await ensureSessions(input.date, input.date, [input.branchId]);
  await siteChanged();
  if (input.capacityRegular > bookedR || input.capacityUrgent > bookedU) await (await import("./waitlist")).notifyWaitlist(targetId);
  return { sessionId: targetId, moved: moved.length };
}
