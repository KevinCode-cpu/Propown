import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  commission,
  contactsUnlocked,
  convertArea,
  currency,
  discover,
  refundPreview,
} from "@/services/rules";
import {
  authService,
  chatService,
  dealService,
  notificationService,
  propertyService,
  preferencesService,
  requestService,
  savedService,
  store,
} from "@/services/store";
import type { Boundary, Deal } from "@/services/types";
import { districtsFor, locationParts, stateCenter, states } from "@/services/locations";
import { parseBuySearch, rangeError, readRangeValue } from "@/services/catalog-filters";
const sample = (changes: Partial<Deal> = {}): Deal => ({
  id: "d1",
  conversationId: "c1",
  propertyId: "1",
  buyer: "buyer-2056",
  seller: "seller-1024",
  area: 20,
  unit: "Dismil",
  price: 100000,
  buyerConfirmed: true,
  sellerConfirmed: true,
  buyerPaid: false,
  sellerPaid: false,
  buyerRefund: false,
  sellerRefund: false,
  cancelled: false,
  refundStatus: "None",
  ...changes,
});
const approved = { declarationsAccepted: true, locationConfirmed: true };
function createDeal() {
  authService.login("buyer");
  requestService.send("1");
  authService.login("seller");
  requestService.respond("r1", "Accepted");
  chatService.offer("c1", 20, 100000, "Dismil");
  const offer = store.get().conversations[0]?.offers[0];
  if (!offer) throw new Error("Offer missing");
  authService.login("buyer");
  chatService.respondOffer("c1", offer.id, "Accepted");
  return "d1";
}
beforeEach(() => store.reset());
describe("Propown business rules", () => {
  it("covers all 28 states and 8 union territories with district choices", () => {
    expect(states).toHaveLength(36);
    expect(new Set(states).size).toBe(36);
    for (const state of states) {
      expect(districtsFor(state).length).toBeGreaterThan(0);
      expect(stateCenter(state)).not.toEqual([22.6, 79]);
    }
    expect(districtsFor("Jharkhand")).toHaveLength(24);
    expect(districtsFor("Uttar Pradesh")).toHaveLength(75);
    expect(districtsFor("Puducherry")).toEqual(["Karaikal", "Mahe", "Puducherry", "Yanam"]);
    expect(districtsFor("Maharashtra")).toContain("Pune");
    expect(districtsFor("Tamil Nadu")).toContain("Chennai");
    expect(districtsFor("Ladakh")).toContain("Leh Ladakh");
  });
  it("retains legacy location preferences and disambiguates districts by state", () => {
    expect(locationParts("Ramgarh")).toEqual({ state: "Jharkhand", district: "Ramgarh" });
    expect(locationParts("Jamshedpur")).toEqual({ state: "Jharkhand", district: "Jamshedpur" });
    expect(locationParts("Maharashtra")).toEqual({ state: "Maharashtra", district: "" });
    expect(locationParts("Pune, Maharashtra")).toEqual({ state: "Maharashtra", district: "Pune" });
  });
  it("preserves state and district in search URLs", () => {
    expect(
      parseBuySearch({ state: "Maharashtra", district: "Pune", category: "Residential" }),
    ).toEqual({ state: "Maharashtra", district: "Pune", category: "Residential" });
  });
  it("publishes and searches nationwide without changing Jharkhand search", () => {
    authService.login("seller");
    const original = store.get().properties[0];
    if (!original) throw new Error("Missing seed listing");
    const id = propertyService.publish(
      {
        ...original,
        state: "Maharashtra",
        district: "Pune",
        locality: "Wagholi",
        approximate: [18.6, 73.9],
      },
      undefined,
      approved,
    );
    expect(
      discover(store.get().properties, { state: "Maharashtra", district: "Pune" }).map((p) => p.id),
    ).toEqual([id]);
    expect(
      discover(store.get().properties, { location: "Pune, Maharashtra" }).map((p) => p.id),
    ).toEqual([id]);
    expect(discover(store.get().properties, { state: "Jharkhand", district: "Pune" })).toEqual([]);
    expect(discover(store.get().properties, { location: "Ramgarh" }).map((p) => p.id)).toContain(
      original.id,
    );
    expect(discover(store.get().properties, { state: "Jharkhand" })).toHaveLength(6);
  });
  it("retains nationwide private profiles independently for each participant", () => {
    authService.login("buyer");
    const session = store.get().session;
    if (!session) throw new Error("Missing session");
    authService.profile({ ...session.profile, state: "Tamil Nadu", district: "Chennai" });
    authService.switch("seller");
    expect(store.get().session?.profile.state).toBe("Jharkhand");
    authService.switch("buyer");
    expect(store.get().session?.profile.district).toBe("Chennai");
    expect(store.get().session?.profile.state).toBe("Tamil Nadu");
  });
  it("preserves each demo profile when switching buyer and seller accounts", () => {
    authService.login("buyer");
    const buyer = store.get().session;
    if (!buyer) throw new Error("Missing buyer");
    authService.profile({ ...buyer.profile, name: "Ananya Demo", locality: "Kuju" });
    authService.switch("seller");
    expect(store.get().session?.profile.name).toBe("Demo Seller");
    const seller = store.get().session;
    if (!seller) throw new Error("Missing seller");
    authService.profile({ ...seller.profile, name: "Landowner Demo" });
    authService.switch("buyer");
    expect(store.get().session?.profile.name).toBe("Ananya Demo");
    expect(store.get().session?.profile.locality).toBe("Kuju");
    authService.switch("seller");
    expect(store.get().session?.profile.name).toBe("Landowner Demo");
  });
  it("keeps a saved demo profile after logout and login", () => {
    authService.login("buyer");
    const user = store.get().session;
    if (!user) throw new Error("Missing user");
    authService.profile({ ...user.profile, name: "Returning Demo Buyer" });
    authService.logout();
    authService.login("buyer");
    expect(store.get().session?.profile.name).toBe("Returning Demo Buyer");
  });
  it("keeps notification preferences separate between demo participants", () => {
    authService.login("buyer");
    preferencesService.setNotifications(false);
    authService.switch("seller");
    expect(store.get().notificationPreferences?.["seller-1024"]).toBeUndefined();
    preferencesService.setNotifications(true);
    authService.switch("buyer");
    expect(store.get().notificationPreferences?.["buyer-2056"]).toBe(false);
    expect(store.get().notificationPreferences?.["seller-1024"]).toBe(true);
  });

  it("keeps listings discoverable when regional conversion is unavailable and no unit filter is applied", () =>
    expect(discover(store.get().properties, { unit: "Katha" })).toHaveLength(6));
  it("parses Indian grouping, fractional bounds, zero and the selected measurement unit", () => {
    expect(
      parseBuySearch({ max: "25,00,000", minArea: ".125", minPerUnit: 0, unit: "Acre" }),
    ).toEqual({
      max: 2500000,
      minArea: 0.125,
      minPerUnit: 0,
      unit: "Acre",
    });
    expect(readRangeValue("25,0")).toBeUndefined();
    expect(readRangeValue(true)).toBeUndefined();
    expect(rangeError({ min: 11, max: 10 })).toBe(
      "Minimum budget must be at or below the maximum.",
    );
    expect(discover(store.get().properties, { max: 0 })).toEqual([]);
  });
  it("matches location words in either order and preserves exact district constraints with a radius", () => {
    const properties = store.get().properties;
    expect(discover(properties, { location: "Jharkhand Ramgarh" })).toHaveLength(2);
    const nearby = { radius: 50, origin: [23.6, 85.6] as [number, number] };
    expect(discover(properties, { ...nearby, location: "Ramgarh" }).length).toBeGreaterThan(2);
    expect(
      discover(properties, { ...nearby, state: "jharkhand", district: "ramgarh" }),
    ).toHaveLength(2);
    expect(discover(properties, { radius: 50 })).toEqual([]);
  });
  it("includes exact converted area and price boundaries in the demo", () => {
    const property = store.get().properties[0]!;
    const acre = { ...property, area: 1, unit: "Acre" as const, pricePerUnit: 100000 };
    expect(
      discover([acre], {
        unit: "Dismil",
        minArea: 100,
        maxArea: 100,
        minPerUnit: 1000,
        maxPerUnit: 1000,
      }),
    ).toHaveLength(1);
  });
  it("saves listing drafts without exposing them in ordinary search", () => {
    authService.login("seller");
    const p = store.get().properties[0];
    if (!p) throw new Error("Missing property");
    const id = propertyService.publish({ ...p, title: "A draft plot in Ramgarh", status: "Draft" });
    expect(discover(store.get().properties, {}).map((p) => p.id)).not.toContain(id);
  });
  it("publishes a listing into shared public search", () => {
    authService.login("buyer");
    const p = store.get().properties[0];
    if (!p) throw new Error("Missing property");
    const id = propertyService.publish(
      { ...p, title: "New plot in Ramgarh", status: "Available" },
      undefined,
      approved,
    );
    expect(discover(store.get().properties, {}).map((p) => p.id)).toContain(id);
  });
  it("prevents editing agreed terms after mutual confirmation", () => {
    const id = createDeal();
    dealService.confirm(id);
    authService.login("seller");
    dealService.confirm(id);
    const p = store.get().properties[0];
    if (!p) throw new Error("Missing property");
    expect(() => propertyService.publish({ ...p, pricePerUnit: 1 }, "1")).toThrow(
      "Resolve the confirmed deal",
    );
    expect(store.get().deals[0]?.price).toBe(100000);
  });

  it("charges 0.05% per party: ₹1,000 on ₹20,00,000", () => expect(commission(2000000)).toBe(1000));
  it("charges ₹1,125 on the ₹22,50,000 listing", () => expect(commission(2250000)).toBe(1125));
  it("keeps contacts locked when only the buyer pays", () =>
    expect(contactsUnlocked(sample({ buyerPaid: true }))).toBe(false));
  it("requires both confirmations even after both payments", () =>
    expect(
      contactsUnlocked(sample({ buyerPaid: true, sellerPaid: true, sellerConfirmed: false })),
    ).toBe(false));
  it("unlocks after mutual confirmation and both payments", () =>
    expect(contactsUnlocked(sample({ buyerPaid: true, sellerPaid: true }))).toBe(true));
  it("refunds the single payer ₹1,000 without deduction", () =>
    expect(refundPreview(sample({ buyerPaid: true }))).toEqual({
      deduction: 0,
      amount: 1000,
      ready: true,
    }));
  it("deducts ₹100 and refunds ₹900 after both tickets", () =>
    expect(
      refundPreview(
        sample({ buyerPaid: true, sellerPaid: true, buyerRefund: true, sellerRefund: true }),
      ),
    ).toEqual({ deduction: 100, amount: 900, ready: true }));
  it("keeps one-sided post-unlock refunds pending", () =>
    expect(
      refundPreview(sample({ buyerPaid: true, sellerPaid: true, buyerRefund: true })).ready,
    ).toBe(false));
  it("never uses universal Katha or Bigha conversion", () => {
    expect(convertArea(20, "Katha", "Dismil")).toBeNull();
    expect(convertArea(20, "Bigha", "Acre")).toBeNull();
  });
  it("public search excludes all non-available statuses", () => {
    authService.login("seller");
    propertyService.status("1", "Reserved");
    propertyService.status("2", "Sold", true);
    expect(discover(store.get().properties, {}).map((p) => p.id)).not.toContain("1");
    expect(discover(store.get().properties, {}).map((p) => p.id)).not.toContain("2");
  });
  it("requires explicit seller confirmation for Sold", () => {
    authService.login("seller");
    expect(() => propertyService.status("1", "Sold")).toThrow("Explicit seller");
    expect(store.get().properties[0]?.status).toBe("Available");
    propertyService.status("1", "Sold", true);
    expect(store.get().properties[0]?.status).toBe("Sold");
  });
  it("does not expose contacts or exact coordinates in public listing data", () => {
    for (const p of store.get().properties) {
      expect(p).not.toHaveProperty("mobile");
      expect(p).not.toHaveProperty("email");
      expect(p).not.toHaveProperty("exactCoordinates");
      expect(p).not.toHaveProperty("boundary");
    }
  });
  it("requires sign-in for saves and requests", () => {
    expect(() => savedService.toggle("1")).toThrow("sign in");
    expect(() => requestService.send("1")).toThrow("sign in");
  });
  it("prevents duplicate pending interest requests", () => {
    authService.login("buyer");
    requestService.send("1");
    expect(() => requestService.send("1")).toThrow("already sent");
    expect(store.get().requests).toHaveLength(1);
  });
  it("rejects stale offers after a conversation is closed", () => {
    authService.login("buyer");
    requestService.send("1");
    authService.login("seller");
    requestService.respond("r1", "Accepted");
    chatService.offer("c1", 20, 100000, "Dismil");
    const offer = store.get().conversations[0]?.offers[0];
    if (!offer) throw new Error("Missing offer");
    chatService.end("c1");
    authService.login("buyer");
    expect(() => chatService.respondOffer("c1", offer.id, "Accepted")).toThrow();
    expect(store.get().deals).toHaveLength(0);
  });
  it("allows fresh interest after the previous conversation ends", () => {
    authService.login("buyer");
    requestService.send("1");
    authService.login("seller");
    requestService.respond("r1", "Accepted");
    chatService.end("c1");
    authService.login("buyer");
    expect(() => requestService.send("1")).not.toThrow();
    expect(store.get().requests).toHaveLength(2);
  });
  it("does not accept interest in a property that is now sold", () => {
    authService.login("buyer");
    requestService.send("1");
    authService.login("seller");
    propertyService.status("1", "Sold", true);
    expect(() => requestService.respond("r1", "Accepted")).toThrow();
    expect(store.get().requests[0]?.status).toBe("Pending");
    expect(store.get().conversations).toHaveLength(0);
  });
  it("does not negotiate or pay for a property that became unavailable", () => {
    const id = createDeal();
    dealService.confirm(id);
    authService.login("seller");
    propertyService.status("1", "Sold", true);
    expect(() => dealService.confirm(id)).toThrow();
    expect(store.get().deals[0]?.sellerConfirmed).toBe(false);
  });
  it("does not silently create a new listing for a missing edit ID", () => {
    authService.login("seller");
    const p = store.get().properties[0];
    if (!p) throw new Error("Missing property");
    expect(() => propertyService.publish({ ...p }, "missing-listing")).toThrow();
    expect(store.get().properties).toHaveLength(6);
  });
  it("blocks new offers and acceptance of old offers for sold land", () => {
    authService.login("buyer");
    requestService.send("1");
    authService.login("seller");
    requestService.respond("r1", "Accepted");
    chatService.offer("c1", 20, 100000, "Dismil");
    const offer = store.get().conversations[0]?.offers[0];
    if (!offer) throw new Error("Missing offer");
    propertyService.status("1", "Sold", true);
    expect(() => chatService.offer("c1", 20, 100000, "Dismil")).toThrow();
    authService.login("buyer");
    expect(() => chatService.respondOffer("c1", offer.id, "Accepted")).toThrow();
    expect(store.get().deals).toHaveLength(0);
  });
  it("blocks payment if mutually confirmed land becomes unavailable", () => {
    const id = createDeal();
    dealService.confirm(id);
    authService.login("seller");
    dealService.confirm(id);
    propertyService.status("1", "Withdrawn");
    expect(() => dealService.pay(id)).toThrow();
    expect(store.get().deals[0]?.sellerPaid).toBe(false);
  });
  it("cannot change Sold back to Reserved by repeating a completed payment", () => {
    const id = createDeal();
    dealService.confirm(id);
    authService.login("seller");
    dealService.confirm(id);
    dealService.pay(id);
    authService.login("buyer");
    dealService.pay(id);
    authService.login("seller");
    propertyService.status("1", "Sold", true);
    dealService.pay(id);
    expect(store.get().properties[0]?.status).toBe("Sold");
    expect(dealService.paymentRecords()).toHaveLength(1);
  });
  it("allows fresh interest after an unpaid cancellation", () => {
    const id = createDeal();
    dealService.refund(id, "Restart negotiations later");
    requestService.send("1");
    expect(store.get().requests).toHaveLength(2);
    expect(store.get().requests.find((r) => r.id === "r1")?.status).toBe("Closed");
  });
  it("sorts land areas using comparable units rather than raw numbers", () => {
    const p = store.get().properties[0];
    if (!p) throw new Error("Missing property");
    const plots = [
      { ...p, id: "large", area: 1, unit: "Acre" as const },
      { ...p, id: "small", area: 20, unit: "Dismil" as const },
    ];
    expect(discover(plots, { sort: "area-asc", unit: "Dismil" }).map((p) => p.id)).toEqual([
      "small",
      "large",
    ]);
    expect(discover(plots, { sort: "area-desc", unit: "Dismil" }).map((p) => p.id)).toEqual([
      "large",
      "small",
    ]);
  });
  it("creates an anonymous conversation only after owner acceptance", () => {
    authService.login("buyer");
    requestService.send("1");
    expect(() => requestService.respond("r1", "Accepted")).toThrow("not permitted");
    authService.login("seller");
    requestService.respond("r1", "Accepted");
    expect(store.get().conversations).toHaveLength(1);
    expect(store.get().conversations[0]).not.toHaveProperty("mobile");
  });
  it("requires mutual confirmation before payment", () => {
    const id = createDeal();
    dealService.confirm(id);
    expect(() => dealService.pay(id)).toThrow("Both parties");
    expect(store.get().deals[0]?.buyerPaid).toBe(false);
  });
  it("reserves land after both payments without marking Sold", () => {
    const id = createDeal();
    dealService.confirm(id);
    authService.login("seller");
    dealService.confirm(id);
    dealService.pay(id);
    authService.login("buyer");
    dealService.pay(id);
    expect(store.get().properties[0]?.status).toBe("Reserved");
    expect(() => dealService.contacts(id)).not.toThrow();
    authService.login("seller");
    expect(() => propertyService.status("1", "Available")).toThrow("Resolve");
  });
  it("cancels unpaid deals with no refund and closes chat", () => {
    const id = createDeal();
    dealService.refund(id, "No longer interested");
    expect(store.get().deals[0]?.cancelled).toBe(true);
    expect(store.get().deals[0]?.refundStatus).toBe("None");
    expect(store.get().conversations[0]?.closed).toBe(true);
  });
  it("processes single-payer cancellation with full refund", () => {
    const id = createDeal();
    dealService.confirm(id);
    authService.login("seller");
    dealService.confirm(id);
    authService.login("buyer");
    dealService.pay(id);
    dealService.refund(id, "Cancelled before unlocking");
    expect(dealService.paymentRecords()[0]?.refund).toBe(1000);
    expect(store.get().conversations[0]?.closed).toBe(true);
    expect(() => dealService.contacts(id)).toThrow("locked");
  });
  it("waits for the second ticket then processes 90% mutual refunds", () => {
    const id = createDeal();
    dealService.confirm(id);
    authService.login("seller");
    dealService.confirm(id);
    dealService.pay(id);
    authService.login("buyer");
    dealService.pay(id);
    dealService.refund(id, "Inspection unsuccessful");
    expect(store.get().deals[0]?.refundStatus).toBe("Awaiting Other Party’s Refund Request");
    expect(store.get().deals[0]?.cancelled).toBe(false);
    authService.login("seller");
    dealService.refund(id, "Agreed cancellation");
    expect(store.get().deals[0]?.cancelled).toBe(true);
    expect(dealService.paymentRecords()[0]?.refund).toBe(900);
    expect(store.get().properties[0]?.status).toBe("Awaiting Confirmation");
    propertyService.status("1", "Available");
    expect(store.get().properties[0]?.status).toBe("Available");
  });

  it("requires a completed publish flow before a draft becomes available", () => {
    authService.login("seller");
    const original = store.get().properties[0]!;
    const draftId = propertyService.publish({ ...original, title: "", status: "Draft" });
    expect(() => propertyService.status(draftId, "Available")).toThrow(/publish this draft/i);
    expect(() => propertyService.status(draftId, "Withdrawn")).toThrow(/publish this draft/i);
    expect(() => propertyService.publish({ ...original }, draftId)).toThrow(
      /confirm the listing location/i,
    );
    expect(() =>
      propertyService.publish({ ...original }, draftId, { locationConfirmed: true }),
    ).toThrow(/ownership declarations/i);
    propertyService.publish({ ...original }, draftId, approved);
    expect(discover(store.get().properties, {}).some(({ id }) => id === draftId)).toBe(true);
  });

  it("keeps the second payment available when the seller reserves a confirmed deal", () => {
    const id = createDeal();
    dealService.confirm(id);
    authService.login("seller");
    dealService.confirm(id);
    authService.login("buyer");
    dealService.pay(id);
    authService.login("seller");
    propertyService.status("1", "Reserved");
    dealService.pay(id);
    expect(contactsUnlocked(store.get().deals[0]!)).toBe(true);
  });

  it("rejects a listing write without changing memory or browser storage when the save fails", () => {
    authService.login("seller");
    const before = store.get();
    const storage = localStorage.getItem("propown-demo-v1");
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    try {
      expect(() =>
        propertyService.publish(
          { ...before.properties[0]!, photos: ["data:image/png;base64,AAA"] },
          "1",
          approved,
        ),
      ).toThrow(/could not be saved/i);
      expect(store.get()).toBe(before);
      expect(localStorage.getItem("propown-demo-v1")).toBe(storage);
    } finally {
      write.mockRestore();
    }
  });

  it("restores saved boundaries for the owner and leaves them out of public results", () => {
    authService.login("seller");
    const original = store.get().properties[0]!;
    const boundary: Boundary = {
      type: "Polygon",
      coordinates: [
        [
          [85, 23],
          [85.2, 23],
          [85.2, 23.2],
          [85, 23],
        ],
      ],
    };
    propertyService.publish(original, "1", { ...approved, boundary });
    store.reset();
    store.hydrate();
    expect(propertyService.boundary("1")).toEqual(boundary);
    expect(discover(store.get().properties, {}).find(({ id }) => id === "1")).not.toHaveProperty(
      "boundary",
    );
    authService.login("buyer");
    expect(() => propertyService.boundary("1")).toThrow(/only the owner/i);
  });

  it("uses the selected origin to calculate radius and nearest listing order", () => {
    const original = store.get().properties[0]!;
    const plots = [
      { ...original, id: "far", approximate: [23.6, 85.8] as [number, number], distance: 0 },
      { ...original, id: "near", approximate: [23.6, 85.51] as [number, number], distance: 100 },
    ];
    expect(discover(plots, { origin: [23.6, 85.5], sort: "nearest" }).map(({ id }) => id)).toEqual([
      "near",
      "far",
    ]);
    expect(discover(plots, { origin: [23.6, 85.5], radius: 5 }).map(({ id }) => id)).toEqual([
      "near",
    ]);
    expect(discover(plots, {})[0]?.distance).toBeNull();
  });

  it("scopes read status and refund notifications to the intended participant", () => {
    const id = createDeal();
    dealService.confirm(id);
    authService.login("seller");
    dealService.confirm(id);
    dealService.pay(id);
    authService.login("buyer");
    dealService.pay(id);
    notificationService.readAll();
    expect(
      store
        .get()
        .notices.filter((notice) => notice.recipient === "seller-1024")
        .every((notice) => !notice.read),
    ).toBe(true);
    dealService.refund(id, "Inspection did not proceed");
    dealService.refund(id, "Repeated request");
    expect(
      store
        .get()
        .notices.filter((notice) => notice.title === "The other party requested a refund")
        .map((notice) => notice.recipient),
    ).toEqual(["seller-1024"]);
  });

  it("shows paise and keeps the deduction and refund in whole paise", () => {
    expect(currency(commission(500))).toBe("₹0.25");
    expect(
      refundPreview(sample({ area: 1, price: 500, buyerPaid: true, sellerPaid: true })),
    ).toMatchObject({
      deduction: 0.03,
      amount: 0.22,
    });
  });
});
