import { beforeEach, describe, expect, it } from "vitest";
import { resetDb, branch, staffActor } from "./helpers";
import { closeDate } from "@/server/services/admin";
import { workingDays } from "@/server/services/schedule-changes";
import { forgetSessionsMemo } from "@/server/services/schedule";
import { setSetting } from "@/server/services/settings";
import { REST_CYCLE_DEFAULT, isRestDay } from "@/server/lib/rest-cycle";
import { occLabel, occParts } from "@/lib/occupancy";
import { addDays, cairoDate, weekdayOf } from "@/server/lib/time";

beforeEach(resetDb);

describe("the new-booking calendar knows the branch's working days", () => {
  it("lists only days that have periods, in order, and never a past day", async () => {
    await setSetting("restCycle", { ...REST_CYCLE_DEFAULT, enabled: false });
    forgetSessionsMemo();
    const b = await branch("mohandessin");
    const days = await workingDays(b.id);
    const today = cairoDate();
    expect(days.length).toBeGreaterThan(10);
    expect(days).toEqual([...days].sort());
    expect(days.every((d) => d >= today && d <= addDays(today, 62))).toBe(true);
    // the clinic works Saturday to Wednesday: Thursday (4) and Friday (5) are never offered
    expect(days.some((d) => [4, 5].includes(weekdayOf(d)))).toBe(false);
  });

  it("leaves out a day the clinic closed, and the weeks of rest", async () => {
    await setSetting("restCycle", { ...REST_CYCLE_DEFAULT, enabled: false });
    forgetSessionsMemo();
    const b = await branch("mohandessin"), owner = await staffActor("owner");
    const first = (await workingDays(b.id)).find((d) => d > cairoDate())!;
    await closeDate(owner, { branchId: b.id, date: first });
    forgetSessionsMemo();
    expect(await workingDays(b.id)).not.toContain(first);
    // with the rest cycle on, no rest day is offered
    const cycle = { ...REST_CYCLE_DEFAULT, enabled: true };
    await setSetting("restCycle", cycle);
    forgetSessionsMemo();
    const withRest = await workingDays(b.id);
    expect(withRest.some((d) => isRestDay(cycle, d))).toBe(false);
  });
});

describe("place counts are written in words", () => {
  it("uses full names, and a kind with no places left to speak of is dropped by the chip", () => {
    expect(occLabel("regular")).toEqual(["عادي", "Regular"]);
    expect(occLabel("urgent")).toEqual(["مستعجل", "Urgent"]);
    expect(occLabel("places")).toEqual(["أماكن", "Places"]);
    // close to the day, unsold urgent places turn regular: urgent reads 0 of 0, which the chip does not show
    const soon = occParts({ startsAt: new Date(Date.now() + 3_600_000), capacityRegular: 13, capacityUrgent: 2, takenRegular: 4, takenUrgent: 0 }, { isOnline: false, releaseHours: 48 });
    expect(soon).toEqual([{ key: "regular", taken: 4, cap: 15 }, { key: "urgent", taken: 0, cap: 0 }]);
  });
});
