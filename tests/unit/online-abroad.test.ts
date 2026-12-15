import { beforeEach, describe, expect, it } from "vitest";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { createManualBooking, onlineQuote } from "@/server/services/bookings";
import { branchAvailability } from "@/server/services/schedule";
import { DEFAULTS, setSetting, type OnlineSeats } from "@/server/services/settings";
import { ownCategories, pickSeat } from "@/server/services/online-seats";

beforeEach(resetDb);

const cfg = (seats: Partial<OnlineSeats["seats"]>, extra: Partial<OnlineSeats> = {}): OnlineSeats =>
  ({ ...DEFAULTS.onlineSeats, seats: { egyptian: 0, resident: 0, abroad: 0, foreign: 0, urgent: 0, ...seats }, ...extra });
const book = async (owner: Awaited<ReturnType<typeof staffActor>>, sessionId: string, residenceCountry: string, nationality: string) =>
  createManualBooking(owner, { sessionId, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed", residenceCountry, nationality });
const stateFor = async (s: { id: string; branchId: string; date: string }, residence: string, nationality: string) =>
  (await branchAvailability(s.branchId, new Date(), { residence, nationality })).days[s.date].periods.find((p) => p.id === s.id)?.state;

describe("online places by group", () => {
  it("each patient belongs to groups by residence and nationality", () => {
    expect(ownCategories("EG", "EG")).toEqual(["egyptian", "resident"]);
    expect(ownCategories("EG", "SA")).toEqual(["resident", "foreign"]);
    expect(ownCategories("AE", "EG")).toEqual(["abroad"]);
    expect(ownCategories("DE", "DE")).toEqual(["foreign", "abroad"]);
  });

  it("own group first at its price, then the urgent place never cheaper than the patient's own price", () => {
    const far = new Date(Date.now() + 10 * 86_400_000);
    const c = cfg({ resident: 1, abroad: 1, urgent: 1 });
    expect(pickSeat(c, ["abroad"], {}, far)).toMatchObject({ category: "abroad", visitType: "regular", price: 5000 });
    expect(pickSeat(c, ["abroad"], { abroad: 1 }, far)).toMatchObject({ category: "urgent", visitType: "urgent", price: 5000 });
    expect(pickSeat(c, ["egyptian", "resident"], { abroad: 1 }, far)).toMatchObject({ category: "resident", price: 3000 });
    expect(pickSeat(c, ["egyptian", "resident"], { resident: 1 }, far)).toMatchObject({ category: "urgent", price: 4000 });
    expect(pickSeat(c, ["foreign", "abroad"], { abroad: 1, urgent: 1 }, far)).toBeNull();
    // the period's full size is a hard limit
    expect(pickSeat(c, ["abroad"], {}, far, new Date(), 0)).toBeNull();
  });

  it("near the day, places nobody took open to the groups the clinic chose, at the booker's own price", () => {
    const near = new Date(Date.now() + 30 * 3_600_000), far = new Date(Date.now() + 10 * 86_400_000);
    const c = cfg({ resident: 1 });
    expect(pickSeat(c, ["foreign", "abroad"], {}, far)).toBeNull();
    expect(pickSeat(c, ["foreign", "abroad"], {}, near)).toMatchObject({ category: "resident", visitType: "regular", price: 10000, released: true });
    expect(pickSeat({ ...c, releaseTo: { urgent: true, abroad: false, foreign: false } }, ["foreign", "abroad"], {}, near)).toMatchObject({ category: "resident", visitType: "urgent", price: 10000 });
    expect(pickSeat({ ...c, releaseHours: 0 }, ["foreign", "abroad"], {}, near)).toBeNull();
  });

  it("bookings follow the groups: the price and the places each group sees", async () => {
    await setSetting("onlineSeats", cfg({ resident: 1, abroad: 1, urgent: 1 }));
    const owner = await staffActor("owner");
    const s = await makeSession("online", 24 * 10, [2, 1]);
    expect((await book(owner, s.id, "AE", "EG")).price).toBe(5000);
    expect(await onlineQuote(s.id, "SA", "EG")).toMatchObject({ available: true, visitType: "urgent", price: 5000 });
    expect(await onlineQuote(s.id, "EG", "EG")).toMatchObject({ available: true, visitType: "regular", price: 3000 });
    const u = await book(owner, s.id, "SA", "EG");
    expect([u.price, u.visitType, u.seatCategory]).toEqual([5000, "urgent", "urgent"]);
    expect((await onlineQuote(s.id, "DE", "DE")).available).toBe(false);
    expect(await stateFor(s, "DE", "DE")).toBe("full");
    expect(await stateFor(s, "EG", "EG")).toBe("available");
  });
});
