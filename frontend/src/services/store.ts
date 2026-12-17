import { useSyncExternalStore } from "react";
import type { User } from "firebase/auth";
import { emptyMarketplace, seedState, withDemoSamplePhoto } from "./mock";
import { isDemoMode, isHostedGoogleLogin } from "./mode";
import { contactHistoryAgeMs, contactHistoryLimit, containsContact } from "./contact-moderation";
import { listingContactIssue } from "./listing-contact";
import type {
  Boundary,
  MockState,
  Perspective,
  Profile,
  Property,
  PropertyStatus,
  Unit,
} from "./types";
import {
  canRestoreAvailability,
  commission,
  contactsUnlocked,
  mutuallyConfirmed,
  refundPreview,
} from "./rules";
const initialMarketplace = isDemoMode ? seedState : emptyMarketplace;
let state = initialMarketplace();
const serverSnapshot = state;
const listeners = new Set<() => void>();
const storageKey = "propown-demo-v1";
let hydrated = false;
function update(fn: (next: MockState) => void, requirePersistence = false) {
  const next = structuredClone(state);
  fn(next);
  if (isDemoMode && typeof window !== "undefined") {
    try {
      const stored = isHostedGoogleLogin ? { ...next, session: null } : next;
      window.localStorage.setItem(storageKey, JSON.stringify(stored));
    } catch {
      if (requirePersistence) {
        throw new Error(
          "Your listing could not be saved in this browser. Try fewer or smaller photos, or check that browser storage is enabled.",
        );
      }
    }
  }
  state = next;
  listeners.forEach((l) => l());
}
export const store = {
  reset: () => {
    state = initialMarketplace();
    hydrated = false;
    listeners.forEach((l) => l());
  },
  get: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  hydrate: () => {
    if (!isDemoMode || typeof window === "undefined" || hydrated) return;
    hydrated = true;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed: MockState = JSON.parse(raw);
        if (Array.isArray(parsed.properties) && Array.isArray(parsed.deals)) {
          state = {
            ...parsed,
            session: isHostedGoogleLogin ? state.session : parsed.session,
            properties: parsed.properties.map(withDemoSamplePhoto),
            notices: (parsed.notices ?? []).filter((item) => item.recipient),
          };
          listeners.forEach((l) => l());
        }
      }
    } catch {
      /* retain clean demo */
    }
  },
};
export function useMarketplace() {
  return useSyncExternalStore(store.subscribe, store.get, () => serverSnapshot);
}
function current() {
  const session = state.session;
  if (!session) throw new Error("Please sign in to continue.");
  return session;
}
function notice(
  s: MockState,
  recipient: string,
  title: string,
  target: "requests" | "messages" | "deals" | "my-listings",
) {
  s.notices.unshift({
    id: `n${s.notices.length + 1}`,
    recipient,
    title,
    detail: "Demonstration activity",
    read: false,
    target,
  });
}

const dateLabel = () =>
  new Date().toLocaleDateString("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

type ListingInput = Omit<Property, "id" | "owner" | "published" | "confirmed" | "distance">;
type ListingOptions = {
  boundary?: Boundary | null;
  declarationsAccepted?: boolean;
  locationConfirmed?: boolean;
};

function validatePublication(property: ListingInput, options: ListingOptions) {
  if (property.title.trim().length < 8 || property.description.trim().length < 20) {
    throw new Error("Add a descriptive title and description before publishing.");
  }
  if (
    property.area <= 0 ||
    property.pricePerUnit <= 0 ||
    !Number.isFinite(property.area * property.pricePerUnit)
  ) {
    throw new Error("Enter a valid area and asking price.");
  }
  if (
    !property.state.trim() ||
    !property.district.trim() ||
    !property.locality.trim() ||
    !options.locationConfirmed
  ) {
    throw new Error("Complete and confirm the listing location.");
  }
  if (!options.declarationsAccepted) throw new Error("Complete all ownership declarations.");
}
export const authService = {
  syncHostedUser: (user: Pick<User, "uid" | "displayName"> | null) => {
    store.hydrate();
    if (!user) {
      if (state.session) authService.logout();
      return;
    }
    const id = `firebase:${user.uid}`;
    if (state.session?.id === id) return;
    update((s) => {
      s.session = {
        id,
        perspective: "buyer",
        profile: s.profiles?.[id] ?? {
          name: user.displayName?.trim() || "Propown member",
          mobile: "",
          district: "",
          state: "",
          locality: "",
          unit: s.unit,
        },
      };
    });
  },
  login: (perspective: Perspective, mobile = "9999999999") =>
    update((s) => {
      const id = perspective === "buyer" ? "buyer-2056" : "seller-1024";
      if (s.session) {
        s.profiles ??= {};
        s.profiles[s.session.id] = s.session.profile;
      }
      s.session = {
        id,
        perspective,
        profile: s.profiles?.[id] ?? {
          name: perspective === "buyer" ? "Demo Buyer" : "Demo Seller",
          mobile,
          district: "Ramgarh",
          state: "Jharkhand",
          locality: "",
          unit: s.unit,
        },
      };
    }),
  logout: () =>
    update((s) => {
      s.session = null;
    }),
  profile: (profile: Profile) => {
    current();
    update((s) => {
      if (s.session) {
        s.session.profile = profile;
        s.profiles ??= {};
        s.profiles[s.session.id] = profile;
      }
    });
  },
  switch: (perspective: Perspective) => authService.login(perspective),
};
export const preferencesService = {
  setNotifications: (enabled: boolean) => {
    const user = current();
    update((s) => {
      s.notificationPreferences ??= {};
      s.notificationPreferences[user.id] = enabled;
    });
  },
  setLocation: (location: string) =>
    update((s) => {
      s.location = location;
    }),
  setUnit: (unit: Unit) =>
    update((s) => {
      s.unit = unit;
    }),
};
export const savedService = {
  toggle: (id: string) => {
    const user = current();
    update((s) => {
      const list = s.saved[user.id] ?? [];
      s.saved[user.id] = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    });
  },
};
export const recentlyViewedService = {
  record: (id: string) => {
    const user = current();
    update((s) => {
      const views = (s.recentlyViewed ??= {});
      views[user.id] = [id, ...(views[user.id] ?? []).filter((previous) => previous !== id)].slice(
        0,
        30,
      );
    });
  },
  clear: () => {
    const user = current();
    update((s) => {
      if (s.recentlyViewed) delete s.recentlyViewed[user.id];
    });
  },
};
export const propertyService = {
  publish: (property: ListingInput, id?: string, options: ListingOptions = {}) => {
    const user = current();
    const result = id ?? `p${crypto.randomUUID()}`;
    update((s) => {
      const existing = s.properties.find((p) => p.id === id);
      if (id && !existing) throw new Error("Listing not found. Return to My Listings.");
      if (existing) {
        if (existing.owner !== user.id) throw new Error("Only the owner can edit this listing.");
        if (s.deals.some((d) => d.propertyId === id && mutuallyConfirmed(d)))
          throw new Error("Resolve the confirmed deal before changing this listing.");
      }
      if (property.status !== "Draft" && property.status !== "Available")
        throw new Error("Choose Save Draft or Publish Property.");
      const contactIssue = listingContactIssue(property);
      if (contactIssue) throw new Error(contactIssue.message);
      if (property.status === "Available") validatePublication(property, options);
      const published =
        existing?.published || (property.status === "Available" ? new Date().toISOString() : "");
      const confirmed = property.status === "Available" ? dateLabel() : (existing?.confirmed ?? "");
      const listing = { ...property, id: result, owner: user.id, published, confirmed };
      if (existing) Object.assign(existing, listing);
      else s.properties.unshift(listing);
      if (options.boundary !== undefined) {
        s.propertyBoundaries ??= {};
        if (options.boundary) s.propertyBoundaries[result] = options.boundary;
        else delete s.propertyBoundaries[result];
      }
    }, true);
    return result;
  },
  boundary: (id: string) => {
    const user = current();
    if (!state.properties.some((p) => p.id === id && p.owner === user.id)) {
      throw new Error("Only the owner can access the listing boundary.");
    }
    return structuredClone(state.propertyBoundaries?.[id] ?? null);
  },
  status: (id: string, status: PropertyStatus, explicit = false) => {
    const user = current();
    update((s) => {
      const p = s.properties.find((p) => p.id === id);
      if (!p || p.owner !== user.id) throw new Error("Only the owner can update this property.");
      if (p.status === "Draft") throw new Error("Publish this draft using the listing form first.");
      if (status === "Sold" && !explicit)
        throw new Error("Explicit seller confirmation is required.");
      if (status === "Available" && !canRestoreAvailability(p, s.deals))
        throw new Error("Resolve the existing deal before restoring availability.");
      p.status = status;
      p.confirmed = dateLabel();
    }, true);
  },
};
export const requestService = {
  send: (propertyId: string) => {
    const user = current();
    const p = state.properties.find((p) => p.id === propertyId);
    if (!p || p.status !== "Available") throw new Error("This property is not available.");
    if (p.owner === user.id) throw new Error("You cannot send interest in your own listing.");
    if (
      state.requests.some(
        (r) =>
          r.propertyId === propertyId &&
          r.buyer === user.id &&
          ["Pending", "Accepted"].includes(r.status),
      )
    )
      throw new Error("You already sent a request for this property.");
    update((s) => {
      s.requests.unshift({
        id: `r${s.requests.length + 1}`,
        propertyId,
        buyer: user.id,
        status: "Pending",
        created: dateLabel(),
      });
      notice(s, p.owner, "New interest request", "requests");
    });
  },
  respond: (id: string, status: "Accepted" | "Rejected" | "Withdrawn") => {
    const user = current();
    update((s) => {
      const r = s.requests.find((r) => r.id === id);
      if (!r || r.status !== "Pending") throw new Error("This request is no longer pending.");
      const p = s.properties.find((p) => p.id === r.propertyId);
      if (status === "Withdrawn" ? r.buyer !== user.id : p?.owner !== user.id)
        throw new Error("This action is not permitted.");
      if (status === "Accepted") requireAvailable(r.propertyId);
      r.status = status;
      if (status === "Accepted" && p) {
        s.conversations.push({
          id: `c${s.conversations.length + 1}`,
          requestId: r.id,
          propertyId: p.id,
          buyer: r.buyer,
          seller: p.owner,
          closed: false,
          messages: [],
          offers: [],
        });
        notice(s, r.buyer, "Your interest request was accepted", "messages");
      } else if (status === "Rejected") {
        notice(s, r.buyer, "Your interest request was declined", "requests");
      }
    });
  },
};
function participant(buyer: string, seller: string) {
  const user = current();
  if (user.id !== buyer && user.id !== seller) throw new Error("This conversation is private.");
  return user;
}
function requireAvailable(propertyId: string, dealId?: string) {
  const property = state.properties.find((p) => p.id === propertyId);
  const confirmedDeal = state.deals.find(
    (d) => d.propertyId === propertyId && mutuallyConfirmed(d),
  );
  const reservedForDeal =
    property?.status === "Reserved" && confirmedDeal && confirmedDeal.id === dealId;
  if (!property || (!["Available", "Negotiating"].includes(property.status) && !reservedForDeal))
    throw new Error("This property is no longer available. Resolve or cancel the existing deal.");
  if (
    state.deals.some((d) => d.propertyId === propertyId && d.id !== dealId && mutuallyConfirmed(d))
  )
    throw new Error("Another confirmed deal already exists for this property.");
}
function closeConversation(s: MockState, id: string) {
  const chat = s.conversations.find((c) => c.id === id);
  if (!chat) return;
  chat.closed = true;
  const request = s.requests.find((r) => r.id === chat.requestId);
  if (request) request.status = "Closed";
  chat.offers.forEach((offer) => {
    if (offer.status === "Pending") offer.status = "Withdrawn";
  });
}
export const chatService = {
  send: (id: string, text: string) => {
    const c = state.conversations.find((c) => c.id === id);
    if (!c) throw new Error("Conversation not found.");
    const u = participant(c.buyer, c.seller);
    if (c.closed) throw new Error("This chat is closed.");
    if (!text.trim()) return;
    const now = Date.now();
    if (!state.deals.some((d) => d.conversationId === id && contactsUnlocked(d))) {
      const recent = c.messages
        .filter(
          (message) =>
            message.sender === u.id && (message.sentAt ?? now) >= now - contactHistoryAgeMs,
        )
        .slice(-contactHistoryLimit)
        .reverse()
        .map((message) => message.text);
      if (containsContact(text, recent, u.profile.name)) {
        throw new Error("Contact details and external links are restricted in this conversation.");
      }
    }
    update((s) => {
      const chat = s.conversations.find((c) => c.id === id);
      chat?.messages.push({
        id: `m${Date.now()}`,
        sender: u.id,
        text: text.trim(),
        time: new Date(now).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
        sentAt: now,
      });
    });
  },
  offer: (id: string, area: number, price: number, unit: Unit) => {
    const c = state.conversations.find((c) => c.id === id);
    if (!c) throw new Error("Conversation not found.");
    const u = participant(c.buyer, c.seller);
    if (c.closed || state.deals.some((d) => d.conversationId === id && !d.cancelled))
      throw new Error("A deal already exists, or this chat has ended.");
    requireAvailable(c.propertyId);
    if (area <= 0 || price <= 0 || !Number.isFinite(area * price))
      throw new Error("Enter a valid area and price.");
    update((s) => {
      s.conversations
        .find((c) => c.id === id)
        ?.offers.push({ id: `o${Date.now()}`, author: u.id, area, price, unit, status: "Pending" });
    });
  },
  respondOffer: (cid: string, oid: string, status: "Accepted" | "Rejected" | "Withdrawn") => {
    const c = state.conversations.find((c) => c.id === cid);
    const o = c?.offers.find((o) => o.id === oid);
    if (!c || !o || o.status !== "Pending") throw new Error("Offer unavailable.");
    const u = participant(c.buyer, c.seller);
    if (c.closed) throw new Error("This chat is closed.");
    if (status === "Withdrawn" ? o.author !== u.id : o.author === u.id)
      throw new Error("Only the other party can accept or reject an offer.");
    if (status === "Accepted") requireAvailable(c.propertyId);
    update((s) => {
      const offer = s.conversations.find((c) => c.id === cid)?.offers.find((o) => o.id === oid);
      if (offer) offer.status = status;
      if (status === "Accepted") {
        if (s.deals.some((d) => d.conversationId === cid && !d.cancelled))
          throw new Error("A deal already exists.");
        s.deals.push({
          id: `d${s.deals.length + 1}`,
          conversationId: cid,
          propertyId: c.propertyId,
          buyer: c.buyer,
          seller: c.seller,
          area: o.area,
          unit: o.unit,
          price: o.price,
          buyerConfirmed: false,
          sellerConfirmed: false,
          buyerPaid: false,
          sellerPaid: false,
          buyerRefund: false,
          sellerRefund: false,
          cancelled: false,
          refundStatus: "None",
        });
        notice(s, c.buyer, "Confirm your negotiated deal", "deals");
        notice(s, c.seller, "Confirm your negotiated deal", "deals");
      }
    });
  },
  end: (id: string) => {
    const c = state.conversations.find((c) => c.id === id);
    if (!c) return;
    participant(c.buyer, c.seller);
    if (state.deals.some((d) => d.conversationId === id && !d.cancelled))
      throw new Error("Cancel the active deal before ending this chat.");
    update((s) => {
      closeConversation(s, id);
    });
  },
};
export const dealService = {
  confirm: (id: string) => {
    const d = state.deals.find((d) => d.id === id);
    if (!d || d.cancelled) throw new Error("Deal unavailable.");
    const u = participant(d.buyer, d.seller);
    if (u.id === d.buyer ? d.buyerConfirmed : d.sellerConfirmed) return;
    requireAvailable(d.propertyId, id);
    update((s) => {
      const deal = s.deals.find((d) => d.id === id);
      if (deal) {
        if (u.id === deal.buyer) deal.buyerConfirmed = true;
        else deal.sellerConfirmed = true;
      }
    });
  },
  pay: (id: string) => {
    const d = state.deals.find((d) => d.id === id);
    if (!d || !mutuallyConfirmed(d)) throw new Error("Both parties must confirm before payment.");
    const u = participant(d.buyer, d.seller);
    if (u.id === d.buyer ? d.buyerPaid : d.sellerPaid) return;
    requireAvailable(d.propertyId, id);
    update((s) => {
      const deal = s.deals.find((d) => d.id === id);
      if (!deal) return;
      if (u.id === deal.buyer) deal.buyerPaid = true;
      else deal.sellerPaid = true;
      if (contactsUnlocked(deal)) {
        const p = s.properties.find((p) => p.id === deal.propertyId);
        if (p) p.status = "Reserved";
        notice(s, deal.buyer, "Both demo payments received; contacts unlocked", "deals");
        notice(s, deal.seller, "Both demo payments received; contacts unlocked", "deals");
      }
    });
  },
  refund: (id: string, reason: string) => {
    const d = state.deals.find((d) => d.id === id);
    if (!d || d.cancelled) throw new Error("Deal already closed.");
    if (!reason.trim()) throw new Error("Please provide a cancellation reason.");
    const u = participant(d.buyer, d.seller);
    if (u.id === d.buyer ? d.buyerRefund : d.sellerRefund) return;
    update((s) => {
      const deal = s.deals.find((d) => d.id === id);
      if (!deal) return;
      if (u.id === deal.buyer) deal.buyerRefund = true;
      else deal.sellerRefund = true;
      if (contactsUnlocked(deal) && !(deal.buyerRefund && deal.sellerRefund)) {
        deal.refundStatus = "Awaiting Other Party’s Refund Request";
        const other = u.id === deal.buyer ? deal.seller : deal.buyer;
        notice(s, other, "The other party requested a refund", "deals");
        return;
      }
      deal.cancelled = true;
      deal.refundStatus = deal.buyerPaid || deal.sellerPaid ? "Processed" : "None";
      closeConversation(s, deal.conversationId);
      const p = s.properties.find((p) => p.id === deal.propertyId);
      if (p?.status === "Reserved" && mutuallyConfirmed(d)) p.status = "Awaiting Confirmation";
      notice(s, deal.buyer, "Demonstration cancellation processed", "deals");
      notice(s, deal.seller, "Demonstration cancellation processed", "deals");
    });
  },
  contacts: (id: string) => {
    const d = state.deals.find((d) => d.id === id);
    if (!d) throw new Error("Deal not found.");
    participant(d.buyer, d.seller);
    if (!contactsUnlocked(d)) throw new Error("Contacts remain locked until both parties pay.");
    return {
      buyer: { name: "Fictional Demo Buyer", mobile: "Not a callable number" },
      seller: { name: "Fictional Demo Seller", mobile: "Not a callable number" },
    };
  },
  paymentRecords: () => {
    const u = current();
    return state.deals
      .filter((d) => d.buyer === u.id || d.seller === u.id)
      .filter((d) => (d.buyer === u.id ? d.buyerPaid : d.sellerPaid))
      .map((d) => ({
        deal: d,
        amount: commission(d.area * d.price),
        refund: d.refundStatus === "Processed" ? refundPreview(d).amount : 0,
      }));
  },
};
export const notificationService = {
  readAll: () => {
    const user = current();
    update((s) => {
      s.notices.filter((n) => n.recipient === user.id).forEach((n) => (n.read = true));
    });
  },
};
export const supportService = {
  submit: (reason: string) => {
    current();
    if (!reason.trim()) throw new Error("Please describe the issue.");
    update((s) => s.support.push({ id: `ticket-${s.support.length + 1}`, reason }));
  },
};
