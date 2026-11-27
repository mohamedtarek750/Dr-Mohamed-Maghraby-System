import { asc, eq, inArray } from "drizzle-orm";
import { cache } from "react";
import { db, schema } from "../db";
import { getSettings } from "./settings";

export type BranchInfo = typeof schema.branches.$inferSelect & {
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
  const out: BranchInfo[] = branches.map((b) => {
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
export const getClinic = cache(loadClinic);

export const getContent = cache(async (keys: string[]) => {
  const rows = await db.select().from(schema.contentBlocks).where(inArray(schema.contentBlocks.key, keys));
  return Object.fromEntries(rows.map((r) => [r.key, r]));
});

export const WEEKDAYS: Record<number, [string, string]> = {
  0: ["الأحد", "Sunday"], 1: ["الإثنين", "Monday"], 2: ["الثلاثاء", "Tuesday"], 3: ["الأربعاء", "Wednesday"],
  4: ["الخميس", "Thursday"], 5: ["الجمعة", "Friday"], 6: ["السبت", "Saturday"],
};
