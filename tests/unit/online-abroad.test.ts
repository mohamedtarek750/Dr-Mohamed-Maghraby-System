import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { db, schema } from "@/server/db";
import { createManualBooking, onlineQuote } from "@/server/services/bookings";
import { branchAvailability } from "@/server/services/schedule";
import { getSetting, normalizeSeats, setSetting, type OnlinePlace, type OnlineSeats, type SeatKind } from "@/server/services/settings";
import { patientGroup, pickSeat, seatCounts, seatConflicts, saveOnlineSeats, kindOf } from "@/server/services/online-seats";
import { placesOfBranch, saveBranchPlaces, overrideCapacity } from "@/server/services/admin";

beforeEach(resetDb);

const PRICES = { egypt: 3000, egyptianAbroad: 5000, foreignAbroad: 10000, urgent: 4000 };
const place = (accepts: SeatKind[], releaseHours = 0, releaseTo: SeatKind[] = []): OnlinePlace => ({ accepts, releaseHours, releaseTo });
const cfg = (...places: OnlinePlace[]): OnlineSeats => ({ places, prices: PRICES });
const ABROAD: SeatKind[] = ["egyptianAbroad", "foreignAbroad"];
const book = async (owner: Awaited<ReturnType<typeof staffActor>>, sessionId: string, residenceCountry: string, nationality: string) =>
  createManualBooking(owner, { sessionId, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed", residenceCountry, nationality });
const stateFor = async (s: { id: string; branchId: string; date: string }, residence: string, nationality: string) =>
  (await branchAvailability(s.branchId, new Date(), { residence, nationality })).days[s.date].periods.find((p) => p.id === s.id)?.state;

describe("online places, one by one", () => {
  it("a patient's group follows where they live, and for those abroad their nationality", () => {
    expect(patientGroup("EG", "EG")).toBe("egypt");
    expect(patientGroup("EG", "SA")).toBe("egypt");
    expect(patientGroup("AE", "EG")).toBe("egyptianAbroad");
    expect(patientGroup("DE", "DE")).toBe("foreignAbroad");
  });

  it("the price belongs to the group, never to the place; an urgent booking is never cheaper than the patient's own price", () => {
    const far = new Date(Date.now() + 10 * 86_400_000);
    const c = cfg(place(["egypt"]), place(ABROAD), place(["urgent"]));
    expect(pickSeat(c, "egyptianAbroad", {}, far)).toMatchObject({ category: "egyptianAbroad", visitType: "regular", price: 5000 });
    expect(pickSeat(c, "foreignAbroad", {}, far)).toMatchObject({ category: "foreignAbroad", visitType: "regular", price: 10000 });
    expect(pickSeat(c, "egyptianAbroad", { foreignAbroad: 1 }, far)).toMatchObject({ category: "urgent", visitType: "urgent", price: 5000 });
    expect(pickSeat(c, "egypt", { foreignAbroad: 1 }, far)).toMatchObject({ category: "egypt", price: 3000 });
    expect(pickSeat(c, "egypt", { egypt: 1 }, far)).toMatchObject({ category: "urgent", price: 4000 });
    expect(pickSeat(c, "foreignAbroad", { egyptianAbroad: 1, urgent: 1 }, far)).toBeNull();
    // the day's size is a hard limit
    expect(pickSeat(c, "egyptianAbroad", {}, far, new Date(), { regular: 0, urgent: 0 })).toBeNull();
  });

  it("the doctor's own example: place 1 for anyone in Egypt, place 2 for urgent or anyone abroad", () => {
    const far = new Date(Date.now() + 10 * 86_400_000);
    const c = cfg(place(["egypt"]), place(["urgent", ...ABROAD]));
    expect(seatCounts(c)).toEqual({ regular: 2, urgent: 0 });
    expect(pickSeat(c, "egypt", {}, far)).toMatchObject({ visitType: "regular", price: 3000 });
    expect(pickSeat(c, "egyptianAbroad", {}, far)).toMatchObject({ visitType: "regular", price: 5000 });
    // place 1 taken: someone in Egypt gets place 2 as urgent; place 2 taken by someone abroad: the next one abroad finds nothing
    expect(pickSeat(c, "egypt", { egypt: 1 }, far)).toMatchObject({ visitType: "urgent", price: 4000 });
    expect(pickSeat(c, "foreignAbroad", { egyptianAbroad: 1 }, far)).toBeNull();
    expect(pickSeat(c, "egypt", { egyptianAbroad: 1 }, far)).toMatchObject({ visitType: "regular", price: 3000 });
    expect(pickSeat(c, "egypt", { egypt: 1, urgent: 1 }, far)).toBeNull();
  });

  it("the order of the places never matters: a booking is taken whenever everybody can still be seated", () => {
    const far = new Date(Date.now() + 10 * 86_400_000);
    // one place for Egypt only, one for Egypt or abroad: two from Egypt fit, then nobody; one from Egypt leaves room for abroad
    for (const c of [cfg(place(["egypt"]), place(["egypt", ...ABROAD])), cfg(place(["egypt", ...ABROAD]), place(["egypt"]))]) {
      expect(pickSeat(c, "egypt", { egypt: 1 }, far)).toMatchObject({ visitType: "regular" });
      expect(pickSeat(c, "egyptianAbroad", { egypt: 1 }, far)).toMatchObject({ visitType: "regular", price: 5000 });
      expect(pickSeat(c, "egyptianAbroad", { egypt: 2 }, far)).toBeNull();
      expect(pickSeat(c, "egyptianAbroad", { egyptianAbroad: 1 }, far)).toBeNull();
      expect(pickSeat(c, "egypt", { egyptianAbroad: 1 }, far)).toMatchObject({ visitType: "regular" });
    }
  });

  it("each place has its own opening rule: to whom, and how long before", () => {
    const h = (n: number) => new Date(Date.now() + n * 3_600_000);
    const c = cfg(place(["egypt"], 48, ["foreignAbroad"]), place(["egyptianAbroad"], 24, ["egypt", "urgent"]));
    expect(pickSeat(c, "foreignAbroad", {}, h(100))).toBeNull();
    expect(pickSeat(c, "foreignAbroad", {}, h(30))).toMatchObject({ visitType: "regular", price: 10000 }); // place 1 opened to them, their own price
    expect(pickSeat(c, "egypt", { egypt: 1 }, h(30))).toBeNull(); // place 2 opens only 24 hours before
    expect(pickSeat(c, "egypt", { egypt: 1 }, h(20))).toMatchObject({ visitType: "regular", price: 3000 });
    expect(pickSeat(c, "foreignAbroad", { egypt: 1, egyptianAbroad: 1 }, h(20))).toBeNull(); // only empty places open
    // everybody is re-seated as needed: the patient from Egypt moves to place 2 (now open to them), leaving place 1
    expect(pickSeat(c, "foreignAbroad", { egypt: 1 }, h(20))).toMatchObject({ visitType: "regular", price: 10000 });
    // a place opened to urgent bookings only: a patient whose group has no place is offered urgent, at no less than their own price
    const u = cfg(place(["egypt"], 24, ["urgent"]));
    expect(pickSeat(u, "foreignAbroad", {}, h(30))).toBeNull();
    expect(pickSeat(u, "foreignAbroad", {}, h(20))).toMatchObject({ visitType: "urgent", price: 10000 });
  });

  it("settings saved as a count per group read as the same places and prices", async () => {
    const old = { seats: { egyptian: 1, resident: 1, abroad: 1, foreign: 0, urgent: 1 }, prices: { egyptian: 3000, resident: 3000, abroad: 5000, foreign: 10000, urgent: 4000 }, releaseHours: 48, releaseTo: { urgent: true, abroad: true, foreign: false } };
    const n = normalizeSeats(old);
    expect(n.prices).toEqual(PRICES);
    expect(n.places.map((p) => p.accepts)).toEqual([["egypt"], ["egypt"], ABROAD, ["urgent"]]);
    expect(n.places[0]).toMatchObject({ releaseHours: 48, releaseTo: ["egyptianAbroad", "urgent"] });
    expect(n.places[3]).toMatchObject({ releaseHours: 0, releaseTo: [] });
    expect(seatCounts(n)).toEqual({ regular: 3, urgent: 1 });
    await db.insert(schema.settings).values({ key: "onlineSeats", value: old }).onConflictDoUpdate({ target: schema.settings.key, set: { value: old } });
    expect((await getSetting("onlineSeats")).places).toHaveLength(4);
    // bookings made under the old names keep their kind
    expect([kindOf("resident", "regular"), kindOf("abroad", "regular"), kindOf("foreign", "regular"), kindOf("resident", "urgent"), kindOf(null, "regular")]).toEqual(["egypt", "egyptianAbroad", "foreignAbroad", "urgent", "egypt"]);
  });

  it("bookings follow the places: the price and what each group sees", async () => {
    await setSetting("onlineSeats", cfg(place(["egypt"]), place(ABROAD), place(["urgent"])));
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

  it("saving the places resizes every online day, lists days whose bookings no longer fit, and leaves a day changed by hand alone", async () => {
    await setSetting("onlineSeats", cfg(place(["egypt"]), place(ABROAD), place(["urgent"])));
    const owner = await staffActor("owner");
    const s = await makeSession("online", 24 * 10, [2, 1]);
    const other = await makeSession("online", 24 * 12, [2, 1]);
    await book(owner, s.id, "AE", "EG");
    // one place for Egypt only: the booking of the patient abroad has no place there any more
    const smaller = cfg(place(["egypt"]));
    expect(await seatConflicts(smaller)).toMatchObject([{ date: s.date, booked: 1, left: 1 }]);
    expect(await seatConflicts(cfg(place(["egyptianAbroad"]), place(["egypt"])))).toEqual([]);
    await db.update(schema.sessions).set({ templateId: crypto.randomUUID() }).where(eq(schema.sessions.id, other.id)); // a weekly period
    await overrideCapacity(owner, other.id, { capacityRegular: 5, capacityUrgent: 0 }); // a one-day change under Exceptions
    await saveOnlineSeats(cfg(place(["egypt"]), place(["egyptianAbroad"]), place(["egypt", ...ABROAD]), place(["urgent"])));
    const size = async (id: string) => { const [x] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, id)); return [x.capacityRegular, x.capacityUrgent]; };
    expect(await size(s.id)).toEqual([3, 1]);
    expect(await size(other.id)).toEqual([5, 0]);
    // the day made bigger by hand: its extra places are open to every group
    for (let i = 0; i < 3; i++) expect((await book(owner, other.id, "DE", "DE")).visitType).toBe("regular");
    expect((await onlineQuote(other.id, "DE", "DE")).available).toBe(false); // the two places left are for Egypt and for Egyptians abroad
    expect(await onlineQuote(other.id, "EG", "EG")).toMatchObject({ available: true, visitType: "regular" });
  });
});

describe("places of a clinic branch are set beside its prices", () => {
  it("every upcoming period follows, a day changed by hand keeps its number, and over-booked days are reported", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession("mohandessin", 24 * 5, [13, 2]);
    const fixed = await makeSession("mohandessin", 24 * 6, [13, 2]);
    await db.update(schema.sessions).set({ templateId: crypto.randomUUID() }).where(eq(schema.sessions.id, fixed.id)); // a weekly period
    await overrideCapacity(owner, fixed.id, { capacityRegular: 20, capacityUrgent: 0 });
    for (let i = 0; i < 2; i++) await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    const r = await saveBranchPlaces(owner, s.branchId, { regular: 1, urgent: 1 });
    expect(r.warnings).toMatchObject([{ date: s.date, booked: 2, capacity: 2 }]);
    expect(await placesOfBranch(s.branchId)).toEqual({ regular: 1, urgent: 1 });
    const rows = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, s.branchId), eq(schema.sessions.status, "open")));
    expect(rows.find((x) => x.id === s.id)).toMatchObject({ capacityRegular: 1, capacityUrgent: 1 });
    expect(rows.find((x) => x.id === fixed.id)).toMatchObject({ capacityRegular: 20, capacityUrgent: 0 });
    const tpls = await db.select().from(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.branchId, s.branchId));
    expect(tpls.every((t) => t.capacityRegular === 1 && t.capacityUrgent === 1)).toBe(true);
  });
});
