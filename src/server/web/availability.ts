import { branchAvailability } from "../services/schedule";
import { RateLimitError } from "../lib/audit";

/**
 * What the booking page shows as free, shared for two seconds on each server. When many people open the same branch
 * at the same moment (a rush after the doctor posts the link), they share one reading instead of each asking the
 * database for every place again.
 *
 * Only what is shown is shared. Taking a place always checks the database itself, under a lock, so nobody is ever
 * given a place that the shared reading wrongly showed as free: they are told it has just gone and pick another.
 */
const SHARE_MS = 2_000;
type Who = { residence: string; nationality: string };
const recent = new Map<string, { at: number; value: ReturnType<typeof branchAvailability> }>();

export function sharedAvailability(branchId: string, who?: Who): ReturnType<typeof branchAvailability> {
  if (process.env.VITEST) return branchAvailability(branchId, new Date(), who);
  const key = `${branchId}|${who?.residence ?? ""}|${who?.nationality ?? ""}`;
  const now = Date.now();
  const hit = recent.get(key);
  if (hit && now - hit.at < SHARE_MS) return hit.value;
  if (recent.size > 500) for (const [k, v] of recent) if (now - v.at >= SHARE_MS) recent.delete(k);
  const value = branchAvailability(branchId, new Date(), who);
  recent.set(key, { at: now, value });
  value.catch(() => { if (recent.get(key)?.value === value) recent.delete(key); }); // a failed reading is never shared
  return value;
}

/**
 * A brake on one network address asking for the free places again and again. It is counted in this server's memory,
 * not in the database: these lookups are the busiest request on a booking rush, and a database write for each one
 * would be the heaviest thing they do. It is roomy because many patients share one mobile-network address.
 */
const LOOKS_PER_MINUTE = 600;
const looks = new Map<string, { from: number; n: number }>();
export function countLook(ip: string) {
  if (process.env.VITEST) return;
  const now = Date.now();
  const cur = looks.get(ip);
  if (!cur || now - cur.from >= 60_000) {
    if (looks.size > 5_000) for (const [k, v] of looks) if (now - v.from >= 60_000) looks.delete(k);
    looks.set(ip, { from: now, n: 1 });
    return;
  }
  if (++cur.n > LOOKS_PER_MINUTE) throw new RateLimitError();
}
