/**
 * One shared copy of what the public pages show: clinic details, branches, prices, working days, page texts and the
 * site switches. Every visitor used to read these from the database again. Now the first visitor after a change reads
 * them and everyone else gets the stored copy, so a rush of visitors does not reach the database at all.
 *
 * - Any change from the dashboard clears the copy at once: the function that saves it calls `siteChanged()`.
 * - The copy also renews itself every minute, so a change that ever goes round `siteChanged()` shows a minute later.
 * - Results are stored as JSON: return plain values only (no Date objects).
 * - Never read through it inside booking or payment logic: prices and places there always come from the database.
 */
export const SITE_TAG = "site-data";
const RENEW_SECONDS = 60;

const off = () => !!process.env.VITEST || process.env.SITE_CACHE === "off";

export function siteCached<A extends unknown[], R>(name: string, fn: (...a: A) => Promise<R>): (...a: A) => Promise<R> {
  let stored: ((...a: A) => Promise<R>) | null = null;
  // when the copy is renewed while many visitors arrive together, they share one database read on this server
  const reading = new Map<string, Promise<R>>();
  const readOnce = (...a: A) => {
    const k = JSON.stringify(a);
    let p = reading.get(k);
    if (!p) { p = fn(...a).finally(() => reading.delete(k)); reading.set(k, p); }
    return p;
  };
  return async (...a: A) => {
    if (off()) return fn(...a);
    if (!stored) {
      const { unstable_cache } = await import("next/cache");
      stored = unstable_cache(readOnce, ["site", name], { tags: [SITE_TAG], revalidate: RENEW_SECONDS });
    }
    try { return await stored(...a); } catch (e) {
      // outside the web server (a script) there is no store: read directly
      if (String((e as Error)?.message).includes("incrementalCache missing")) return fn(...a);
      throw e;
    }
  };
}

/** Call after saving anything the public pages show. Inside a dashboard action the next page already has the new data. */
export async function siteChanged() {
  if (off()) return;
  try {
    const { updateTag, revalidateTag } = await import("next/cache");
    try { updateTag(SITE_TAG); } catch { revalidateTag(SITE_TAG, { expire: 0 }); }
  } catch { /* outside the web server nothing is stored */ }
}
