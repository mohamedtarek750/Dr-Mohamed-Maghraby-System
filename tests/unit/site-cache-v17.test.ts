import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { siteCached, siteChanged } from "@/server/lib/site-cache";

/**
 * The shared copy of public data is only a web-server thing: in tests and scripts every read goes straight to the
 * database, so nothing here can hide a stale value. What is checked: the pass-through, and that every function saving
 * something the public pages show also clears the copy.
 */
describe("shared copy of public data", () => {
  it("reads straight through outside the web server", async () => {
    let calls = 0;
    const f = siteCached("t", async (n: number) => { calls++; return n * 2; });
    expect(await f(2)).toBe(4);
    expect(await f(2)).toBe(4);
    expect(calls).toBe(2);
    await expect(siteChanged()).resolves.toBeUndefined();
  });

  it("every save of public data clears the copy", () => {
    const body = (file: string, name: string) => {
      const src = readFileSync(file, "utf8");
      const at = src.indexOf(`export async function ${name}`);
      expect(at, `${name} in ${file}`).toBeGreaterThan(-1);
      const next = src.indexOf("\nexport ", at + 10);
      return src.slice(at, next === -1 ? undefined : next);
    };
    const admin = "src/server/services/admin.ts";
    for (const fn of ["addTemplate", "saveBranchPlaces", "deleteTemplate", "setBranchActive", "saveBranch", "savePrice", "saveMethod", "saveSetting", "saveContent", "setQuestionHidden"])
      expect(body(admin, fn), fn).toContain("siteChanged()");
    expect(body("src/server/services/online-seats.ts", "saveOnlineSeats")).toContain("siteChanged()");
    expect(body("src/server/services/schedule-changes.ts", "updateTemplate")).toContain("siteChanged()");
    expect(body("src/server/services/schedule-changes.ts", "mergePeriods")).toContain("siteChanged()");
    expect(body("src/app/actions/staff.ts", "saveOnlineCutoffAction")).toContain("siteChanged()");
  });

  it("booking and payment logic never read the shared copy", () => {
    for (const f of ["src/server/services/bookings.ts", "src/server/services/schedule.ts", "src/server/services/online-seats.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/siteCached|getSiteSettings|getClinic\b/);
    }
  });
});
