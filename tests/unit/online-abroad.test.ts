import { beforeEach, describe, expect, it } from "vitest";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { createManualBooking, onlineQuote, onlinePlaces, abroadSoon } from "@/server/services/bookings";
import { branchAvailability } from "@/server/services/schedule";
import { DEFAULTS } from "@/server/services/settings";
import { cairoDate, addDays } from "@/server/lib/time";

beforeEach(resetDb);

const book = async (owner: Awaited<ReturnType<typeof staffActor>>, sessionId: string, visitType: "regular" | "urgent", residenceCountry: string, nationality: string) =>
  createManualBooking(owner, { sessionId, visitType, patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed", residenceCountry, nationality });
const stateFor = async (s: { id: string; branchId: string; date: string }, residence: string, nationality: string) =>
  (await branchAvailability(s.branchId, new Date(), { residence, nationality })).days[s.date].periods.find((p) => p.id === s.id)?.state;

describe("online places for patients living abroad", () => {
  it("they take the shared place first; the Egypt place stays for Egypt until two days before", async () => {
    const owner = await staffActor("owner");
    const far = await makeSession("online", 24 * 10, [1, 1]);
    expect(await onlineQuote(far.id, "AE", "EG")).toMatchObject({ available: true, visitType: "urgent", urgentOnly: false });
    await expect(book(owner, far.id, "regular", "AE", "EG")).rejects.toThrow("online_regular_not_for_you");
    await book(owner, far.id, "urgent", "AE", "EG");
    // the shared place is gone: a second patient abroad waits, an Egypt resident still books
    expect((await onlineQuote(far.id, "DE", "DE")).available).toBe(false);
    expect(await stateFor(far, "DE", "DE")).toBe("full");
    expect(await stateFor(far, "EG", "EG")).toBe("available");
  });

  it("close to the day, a free Egypt place opens to a second patient abroad", async () => {
    const owner = await staffActor("owner");
    const near = await makeSession("online", 30, [1, 1]);
    // the shared place is still free: they must take it first
    await expect(book(owner, near.id, "regular", "DE", "DE")).rejects.toThrow("online_shared_place_first");
    await book(owner, near.id, "urgent", "DE", "DE");
    expect(await onlineQuote(near.id, "AE", "EG")).toMatchObject({ available: true, visitType: "regular" });
    expect(await stateFor(near, "AE", "EG")).toBe("available");
    await book(owner, near.id, "regular", "AE", "EG");
    expect((await onlineQuote(near.id, "EG", "EG")).available).toBe(false);
  });

  it("patients abroad pay the near-date price within a week, the normal price after", async () => {
    const owner = await staffActor("owner");
    const soon = await makeSession("online", 24 * 3, [1, 1]);
    const later = await makeSession("online", 24 * 10, [1, 1]);
    expect((await book(owner, soon.id, "urgent", "AE", "EG")).price).toBe(6000);
    expect((await book(owner, later.id, "urgent", "AE", "EG")).price).toBe(5000);
    const q = await onlineQuote(soon.id, "DE", "DE");
    expect(q).toMatchObject({ available: false });
    const soon2 = await makeSession("online", 24 * 4, [1, 1]);
    expect(await onlineQuote(soon2.id, "DE", "DE")).toMatchObject({ available: true, price: 11000, soon: true, laterPrice: 10000 });
    expect((await book(owner, later.id, "regular", "EG", "EG")).price).toBe(3000); // Egypt residents are unchanged
  });

  it("the rules follow the clinic settings", () => {
    const r = { ...DEFAULTS.onlineRules };
    const in30h = new Date(Date.now() + 30 * 3600_000), in5d = new Date(Date.now() + 5 * 86_400_000);
    expect(onlinePlaces(r, "egypt", in5d)).toEqual(["regular", "urgent"]);
    expect(onlinePlaces(r, "foreignAbroad", in5d)).toEqual(["urgent"]);
    expect(onlinePlaces(r, "foreignAbroad", in30h)).toEqual(["urgent", "regular"]);
    expect(onlinePlaces({ ...r, abroadRegularOpenHours: 0 }, "foreignAbroad", in30h)).toEqual(["urgent"]);
    expect(abroadSoon(r, "egyptianAbroad", addDays(cairoDate(), 7))).toBe(true);
    expect(abroadSoon(r, "egyptianAbroad", addDays(cairoDate(), 8))).toBe(false);
    expect(abroadSoon({ ...r, abroadSoonPriceDays: 0 }, "egyptianAbroad", cairoDate())).toBe(false);
    expect(abroadSoon(r, "egypt", cairoDate())).toBe(false);
  });
});
