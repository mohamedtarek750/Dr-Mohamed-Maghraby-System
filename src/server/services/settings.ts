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
};

/** Online places are split into groups; each group has its own number of places in every online period and its own price. */
export type SeatCat = "egyptian" | "resident" | "abroad" | "foreign" | "urgent";
export const SEAT_CATS: SeatCat[] = ["egyptian", "resident", "abroad", "foreign", "urgent"];
export type OnlineSeats = {
  seats: Record<SeatCat, number>;
  prices: Record<SeatCat, number>;
  /** this many hours before the period, places nobody took open to other groups (0 = never) */
  releaseHours: number;
  /** who may take an opened place: urgent bookings (at the urgent price), patients abroad, non-Egyptians (at their own price) */
  releaseTo: { urgent: boolean; abroad: boolean; foreign: boolean };
};
/** The monthly summary e-mailed to the doctor (Owner accounts only, read at sending time). */
export type MonthlyReport = { enabled: boolean };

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
  transfer: { number: "01095042201", accountName: "يارا مصطفى", whatsapp: "01055011901", windowOpen: "12:00", windowClose: "23:59", receiptWindowMin: 20, reviewAlertMin: 120, maxPendingPerPeriod: 3, strikeLimit: 2 } as Transfer,
  restCycle: REST_CYCLE_DEFAULT as RestCycle,
  onlinePricing: { egypt: 3000, egyptianAbroad: 5000, foreignAbroad: 10000, urgentEgypt: 4000, urgentEgyptianAbroad: 6000, urgentForeignAbroad: 11000 } as OnlinePricing,
  clinicRules: { markAttendance: true, visitForms: true } as ClinicRules,
  onlineSeats: {
    seats: { egyptian: 0, resident: 1, abroad: 0, foreign: 0, urgent: 1 },
    prices: { egyptian: 3000, resident: 3000, abroad: 5000, foreign: 10000, urgent: 4000 },
    releaseHours: 48, releaseTo: { urgent: true, abroad: true, foreign: true },
  } as OnlineSeats,
  monthlyReport: { enabled: true } as MonthlyReport,
  onlineRules: { urgentReleaseHours: 48, regularTiers: { egypt: true, egyptianAbroad: false, foreignAbroad: false }, urgentTiers: { egypt: true, egyptianAbroad: true, foreignAbroad: true }, sameDayUrgentFrom: "", abroadRegularOpenHours: 48, abroadSoonPriceDays: 7 } as OnlineRules,
};
type Defaults = typeof DEFAULTS;
export type SettingKey = keyof Defaults;

export async function getSetting<K extends SettingKey>(key: K, tx: DbOrTx = db): Promise<Defaults[K]> {
  const [row] = await tx.select().from(schema.settings).where(eq(schema.settings.key, key));
  return { ...DEFAULTS[key], ...((row?.value as object) ?? {}) } as Defaults[K];
}

export async function getSettings<K extends SettingKey>(keys: K[]): Promise<Pick<Defaults, K>> {
  const rows = await db.select().from(schema.settings).where(inArray(schema.settings.key, keys));
  const out = {} as Pick<Defaults, K>;
  for (const k of keys) {
    const r = rows.find((x) => x.key === k);
    (out as Record<string, unknown>)[k] = { ...DEFAULTS[k], ...((r?.value as object) ?? {}) };
  }
  return out;
}

export async function setSetting<K extends SettingKey>(key: K, value: Defaults[K], tx: DbOrTx = db) {
  await tx
    .insert(schema.settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
}
