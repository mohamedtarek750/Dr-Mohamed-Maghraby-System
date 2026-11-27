import { eq, inArray } from "drizzle-orm";
import { db, schema, type DbOrTx } from "../db";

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
};
export type Contact = { numbers: string[]; open: string; close: string; helpline: string; email: string };
export type Identity = { nameAr: string; nameEn: string; doctorAr: string; doctorEn: string; facebook: string; facebook2: string; instagram: string; youtube: string; tiktok: string };
export type Transfer = { number: string; accountName: string };

export const DEFAULTS = {
  policy: {
    holdOnlineMin: 10, holdTransferMin: 120, bookingWindowDays: 30, closeBeforeMin: 60,
    rescheduleCutoffHours: 6, maxReschedules: 2, cancelCutoffHours: 24, refundPercent: 100,
    refundDifference: false, maxUnpaidHolds: 1,
  } as Policy,
  contact: {
    numbers: ["01142009433", "01055011901", "01020805974", "01035563448"],
    open: "13:00", close: "23:00", helpline: "", email: "",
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
  transfer: { number: "01095042201", accountName: "يارا مصطفى" } as Transfer,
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
