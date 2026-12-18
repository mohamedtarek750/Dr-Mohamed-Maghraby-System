import { eq, inArray } from "drizzle-orm";
import { db, schema, type DbOrTx } from "../db";
import { REST_CYCLE_DEFAULT, type RestCycle } from "../lib/rest-cycle";

export type Policy = {
  holdOnlineMin: number;
  holdTransferMin: number;
  bookingWindowDays: number;
  closeBeforeMin: number;
  rescheduleCutoffHours: number;
  maxReschedules: number;
  cancelCutoffHours: number;
  refundPercent: number;
  refundDifference: boolean;
  maxUnpaidHolds: number;
  /** Urgent places are sold until this many hours before the period; unsold ones then become regular places. */
  urgentReleaseHours: number;
};
export type Contact = { numbers: string[]; open: string; close: string; helpline: string; email: string; emergency: string };
export type Identity = { nameAr: string; nameEn: string; doctorAr: string; doctorEn: string; facebook: string; facebook2: string; instagram: string; youtube: string; tiktok: string };
/** Manual transfers (InstaPay / Vodafone Cash) are offered only inside the booking staff shift. */
export type Transfer = {
  number: string; accountName: string; whatsapp: string; windowOpen: string; windowClose: string;
  /** minutes the patient has to send the receipt image and the transaction reference; the place is held meanwhile */
  receiptWindowMin: number;
  /** a receipt still not reviewed after this many minutes of contact hours is flagged to the Owner */
  reviewAlertMin: number;
  /** a receipt still under review after this many hours releases its place (the Owner is told; staff can still
   *  confirm the money later, then the booking takes a free place or the team moves it). 0 = never */
  reviewReleaseHours: number;
  /** at most this many places per period may wait for a transfer or be under review at once */
  maxPendingPerPeriod: number;
  /** after this many missed receipt windows, manual transfer is switched off for the account (0 = never) */
  strikeLimit: number;
};
/** Online consultation price depends on where the patient lives and their nationality. */
export type OnlinePricing = { egypt: number; egyptianAbroad: number; foreignAbroad: number; urgentEgypt: number; urgentEgyptianAbroad: number; urgentForeignAbroad: number };

/** Online consultation rules, all editable from the dashboard. */
export type Tiers = { egypt: boolean; egyptianAbroad: boolean; foreignAbroad: boolean };
export type OnlineRules = {
  /** urgent online places are kept for urgent bookings until this many hours before; then they open as regular places. 0 = never released */
  urgentReleaseHours: number;
  /** who may take the regular place / the urgent place */
  regularTiers: Tiers; urgentTiers: Tiers;
  /** "HH:MM" Cairo, or "" = off. From this time on the day itself, regular online booking for that day closes
   *  and every free place that day is offered as urgent only. */
  sameDayUrgentFrom: string;
  /** patients living abroad take the shared place first; the place kept for patients living in Egypt opens to them
   *  this many hours before the period if nobody took it. 0 = never */
  abroadRegularOpenHours: number;
  /** patients living abroad pay the "soon" prices (urgentEgyptianAbroad / urgentForeignAbroad) when the appointment is
   *  this many days or fewer after the day they book. 0 = never */
  abroadSoonPriceDays: number;
};

/** The doctor's own rules for the clinic-day screen and the visit forms. Only the Owner changes them. */
export type ClinicRules = {
  /** the clinic-day screen shows the "Done" and "Absent" buttons (to the doctor and anyone given "visits.mark_seen") */
  markAttendance: boolean;
  /** patients fill a visit form before the visit; off = paper forms, nothing is asked or shown */
  visitForms: boolean;
  /** the public site carries the "Questions & answers" section; off = the site as it was before the section existed */
  siteQuestions: boolean;
};

import { type SeatKind, type OnlinePlace, type OnlineSeats } from "@/lib/online-places";
export { SEAT_KINDS, type SeatKind, type OnlinePlace, type OnlineSeats } from "@/lib/online-places";
/** Places in every period of a clinic branch (set beside its prices; a branch not listed uses its periods' own numbers). */
export type BranchPlaces = Record<string, { regular: number; urgent: number }>;

/** Settings saved before places were listed one by one (a count per group) read as the same places. */
export function normalizeSeats(v: unknown): OnlineSeats {
  const x = (v ?? {}) as Record<string, unknown>;
  const old = x.seats as Record<string, number> | undefined;
  if (!old) {
    const places = (Array.isArray(x.places) ? x.places : []) as OnlinePlace[];
    return { places: places.map((p) => ({ accepts: p.accepts ?? [], releaseHours: p.releaseHours ?? 0, releaseTo: p.releaseTo ?? [] })), prices: { ...DEFAULT_SEAT_PRICES, ...((x.prices as object) ?? {}) } };
  }
  const pr = (x.prices ?? {}) as Record<string, number>, to = (x.releaseTo ?? {}) as Record<string, boolean>;
  const hours = Number(x.releaseHours) || 0;
  const open: SeatKind[] = [to.abroad && "egyptianAbroad", to.foreign && "foreignAbroad", to.urgent && "urgent"].filter(Boolean) as SeatKind[];
  const map: [string, SeatKind[]][] = [["egyptian", ["egypt"]], ["resident", ["egypt"]], ["abroad", ["egyptianAbroad", "foreignAbroad"]], ["foreign", ["foreignAbroad"]], ["urgent", ["urgent"]]];
  const places: OnlinePlace[] = [];
  for (const [k, accepts] of map) for (let i = 0; i < (old[k] ?? 0); i++) {
    const urgent = k === "urgent";
    places.push({ accepts, releaseHours: urgent ? 0 : hours, releaseTo: urgent || !hours ? [] : open.filter((o) => !accepts.includes(o)) });
  }
  return { places, prices: { egypt: pr.resident ?? pr.egyptian ?? DEFAULT_SEAT_PRICES.egypt, egyptianAbroad: pr.abroad ?? DEFAULT_SEAT_PRICES.egyptianAbroad, foreignAbroad: pr.foreign ?? DEFAULT_SEAT_PRICES.foreignAbroad, urgent: pr.urgent ?? DEFAULT_SEAT_PRICES.urgent } };
}
const DEFAULT_SEAT_PRICES: Record<SeatKind, number> = { egypt: 3000, egyptianAbroad: 5000, foreignAbroad: 10000, urgent: 4000 };
/** The monthly summary e-mailed to the doctor (Owner accounts only, read at sending time). */
/** mode: its own e-mail on the 1st, or a "last four weeks" part inside each weekly summary (no separate e-mail). */
export type MonthlyReport = { enabled: boolean; mode: "month_start" | "with_weekly" };
export const DIGEST_SECTIONS = ["visits", "absent", "money", "compare", "progress", "upcoming"] as const;
export type DigestSection = (typeof DIGEST_SECTIONS)[number];
/** The weekly summary e-mail to the doctor: which weekday (0 = Sunday) and hour (0–23, Cairo time) it arrives, and what it holds. */
export type WeeklyDigest = { enabled: boolean; day: number; hour: number; sections: Record<DigestSection, boolean> };
/**
 * The daily e-mail to the doctor: the hour it arrives (Cairo time), and its form — one e-mail for the whole day,
 * one e-mail before each period (`leadHours` before it starts), or both.
 */
export type DailyDigest = { hour: number; wholeDay: boolean; perPeriod: boolean; leadHours: number };
/**
 * Numbers behind the doctor's optional alerts: after how many months without a visit a patient counts as not coming
 * back (the follow-up list and its e-mail use the same number), and the weekly income below which he is told (0 = no limit set).
 */
export type MailAlerts = {
  lapsedMonths: number; incomeFloorWeekly: number;
  /** a period the next day with fewer confirmed patients than this is reported as almost empty */
  quietBelow: number;
  /** told once this many people wait for a place in one full period */
  waitlistAtLeast: number;
};

export const DEFAULTS = {
  policy: {
    holdOnlineMin: 10, holdTransferMin: 120, bookingWindowDays: 30, closeBeforeMin: 60,
    rescheduleCutoffHours: 48, maxReschedules: 2, cancelCutoffHours: 168, refundPercent: 100,
    refundDifference: false, maxUnpaidHolds: 1, urgentReleaseHours: 48,
  } as Policy,
  contact: {
    numbers: ["01142009433", "01055011901", "01020805974", "01035563448"],
    open: "13:00", close: "23:00", helpline: "", email: "", emergency: "01142009433",
  } as Contact,
  identity: {
    nameAr: "عيادات د. محمد مغربي — للأمراض النفسية وأمراض المخ والأعصاب",
    nameEn: "Dr. Mohamed Maghraby Clinics — Neurology and Psychiatry",
    doctorAr: "د. محمد مغربي",
    doctorEn: "Dr. Mohamed Maghraby",
    facebook: "https://www.facebook.com/share/1AEA5mrvem/",
    facebook2: "https://www.facebook.com/share/1GnGL9KNDW/",
    instagram: "https://www.instagram.com/mohamed.maghrabyy",
    youtube: "https://www.youtube.com/@dr.mohamedmaghraby",
    tiktok: "https://www.tiktok.com/@mohamed.maghrabyy",
  } as Identity,
  transfer: { number: "01095042201", accountName: "يارا مصطفى", whatsapp: "01055011901", windowOpen: "12:00", windowClose: "23:59", receiptWindowMin: 20, reviewAlertMin: 120, reviewReleaseHours: 24, maxPendingPerPeriod: 3, strikeLimit: 2 } as Transfer,
  restCycle: REST_CYCLE_DEFAULT as RestCycle,
  onlinePricing: { egypt: 3000, egyptianAbroad: 5000, foreignAbroad: 10000, urgentEgypt: 4000, urgentEgyptianAbroad: 6000, urgentForeignAbroad: 11000 } as OnlinePricing,
  clinicRules: { markAttendance: true, visitForms: true, siteQuestions: true } as ClinicRules,
  onlineSeats: {
    places: [
      { accepts: ["egypt"], releaseHours: 48, releaseTo: ["egyptianAbroad", "foreignAbroad", "urgent"] },
      { accepts: ["urgent"], releaseHours: 0, releaseTo: [] },
    ],
    prices: { egypt: 3000, egyptianAbroad: 5000, foreignAbroad: 10000, urgent: 4000 },
  } as OnlineSeats,
  branchPlaces: {} as BranchPlaces,
  monthlyReport: { enabled: true, mode: "month_start" } as MonthlyReport,
  weeklyDigest: { enabled: true, day: 6, hour: 8, sections: { visits: true, absent: true, money: true, compare: true, progress: true, upcoming: true } } as WeeklyDigest,
  dailyDigest: { hour: 7, wholeDay: true, perPeriod: false, leadHours: 1 } as DailyDigest,
  mailAlerts: { lapsedMonths: 3, incomeFloorWeekly: 0, quietBelow: 3, waitlistAtLeast: 3 } as MailAlerts,
  /** the doctor's income target for a month, in pounds (0 = none); shown on the doctor's home page only */
  monthTarget: { amount: 0 },
  /** Question pages the clinic took off the site from the dashboard (by address). The texts live in src/content/questions. */
  questions: { hidden: [] as string[] },
  onlineRules: { urgentReleaseHours: 48, regularTiers: { egypt: true, egyptianAbroad: false, foreignAbroad: false }, urgentTiers: { egypt: true, egyptianAbroad: true, foreignAbroad: true }, sameDayUrgentFrom: "", abroadRegularOpenHours: 48, abroadSoonPriceDays: 7 } as OnlineRules,
};
type Defaults = typeof DEFAULTS;
export type SettingKey = keyof Defaults;

function read<K extends SettingKey>(key: K, stored: unknown): Defaults[K] {
  if (key === "onlineSeats") return (stored ? normalizeSeats(stored) : DEFAULTS.onlineSeats) as Defaults[K];
  return { ...DEFAULTS[key], ...((stored as object) ?? {}) } as Defaults[K];
}

export async function getSetting<K extends SettingKey>(key: K, tx: DbOrTx = db): Promise<Defaults[K]> {
  const [row] = await tx.select().from(schema.settings).where(eq(schema.settings.key, key));
  return read(key, row?.value);
}

export async function getSettings<K extends SettingKey>(keys: K[]): Promise<Pick<Defaults, K>> {
  const rows = await db.select().from(schema.settings).where(inArray(schema.settings.key, keys));
  const out = {} as Pick<Defaults, K>;
  for (const k of keys) {
    const r = rows.find((x) => x.key === k);
    (out as Record<string, unknown>)[k] = read(k, r?.value);
  }
  return out;
}

export async function setSetting<K extends SettingKey>(key: K, value: Defaults[K], tx: DbOrTx = db) {
  await tx
    .insert(schema.settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
}
