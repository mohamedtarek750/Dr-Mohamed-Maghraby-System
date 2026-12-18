import { asc, eq, inArray } from "drizzle-orm";
import { cache } from "react";
import { db, schema } from "../db";
import { getSettings, type DEFAULTS, type SettingKey } from "./settings";
import { siteCached } from "../lib/site-cache";

export type BranchInfo = Omit<typeof schema.branches.$inferSelect, "createdAt"> & {
  prices: { regular: number; urgent: number; urgentOffered: boolean };
  days: number[];
  periods: { weekday: number; startTime: string; endTime: string }[];
};

export async function loadClinic() {
  const s = await getSettings(["identity", "contact", "transfer", "policy"]);
  const branches = await db.select().from(schema.branches).where(eq(schema.branches.active, true)).orderBy(asc(schema.branches.sort));
  const ids = branches.map((b) => b.id);
  const prices = ids.length ? await db.select().from(schema.branchPrices).where(inArray(schema.branchPrices.branchId, ids)) : [];
  const tpl = ids.length ? await db.select().from(schema.scheduleTemplates).where(inArray(schema.scheduleTemplates.branchId, ids)) : [];
  const out: BranchInfo[] = branches.map(({ createdAt: _made, ...b }) => {
    const reg = prices.find((p) => p.branchId === b.id && p.visitType === "regular");
    const urg = prices.find((p) => p.branchId === b.id && p.visitType === "urgent");
    const periods = tpl.filter((t) => t.branchId === b.id && t.active).map((t) => ({ weekday: t.weekday, startTime: t.startTime, endTime: t.endTime }))
      .sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
    return {
      ...b,
      prices: { regular: reg?.price ?? 0, urgent: urg?.price ?? 0, urgentOffered: !!urg?.offered && (urg?.price ?? 0) > 0 },
      days: [...new Set(periods.map((p) => p.weekday))].sort((a, b) => ((a + 1) % 7) - ((b + 1) % 7)),
      periods,
    };
  });
  return { ...s, branches: out };
}
/**
 * What the public site and the patient account show. Read from the shared copy (see lib/site-cache): a rush of
 * visitors does not reach the database. The dashboard reads `getClinicFresh`, straight from the database.
 */
const sharedClinic = siteCached("clinic", loadClinic);
export const getClinic = cache(sharedClinic);
export const getClinicFresh = cache(loadClinic);
/** The same shared copy outside a page (site map, llms.txt, the branches API). */
export const loadClinicShared = sharedClinic;

const sharedContent = siteCached("content", async (keys: string[]) => {
  const rows = await db.select({ key: schema.contentBlocks.key, ar: schema.contentBlocks.ar, en: schema.contentBlocks.en, version: schema.contentBlocks.version })
    .from(schema.contentBlocks).where(inArray(schema.contentBlocks.key, keys));
  return Object.fromEntries(rows.map((r) => [r.key, r]));
});
export const getContent = cache(sharedContent);

/** Site switches and texts kept in the settings, for public pages only (booking logic reads the settings directly). */
const sharedSettings = siteCached("settings", (keys: SettingKey[]) => getSettings(keys) as Promise<Record<string, unknown>>);
export const getSiteSettings = <K extends SettingKey>(keys: K[]) => sharedSettings(keys) as Promise<Pick<typeof DEFAULTS, K>>;

export const WEEKDAYS: Record<number, [string, string]> = {
  0: ["الأحد", "Sunday"], 1: ["الإثنين", "Monday"], 2: ["الثلاثاء", "Tuesday"], 3: ["الأربعاء", "Wednesday"],
  4: ["الخميس", "Thursday"], 5: ["الجمعة", "Friday"], 6: ["السبت", "Saturday"],
};
