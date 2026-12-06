import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { authorization } from "./accounts";
import { api } from "./api";
import { chatKey, conversationPath } from "./chat";
import type { Unit } from "./types";

export interface ListingTerms {
  area: string;
  unit: Unit;
  price_per_unit: string;
}

export interface AgreementTerms extends ListingTerms {
  total_value: string;
  square_metres_per_unit: string | null;
  state: string;
  district: string;
}

export interface NegotiatedOffer extends AgreementTerms {
  id: string;
  mine: boolean;
  status: "Pending" | "Accepted" | "Rejected" | "Withdrawn" | "Countered" | "Confirmed";
  counter_to_id: string | null;
  buyer_confirmed_at: string | null;
  seller_confirmed_at: string | null;
  created_at: string;
}

export interface ConfirmedDeal extends AgreementTerms {
  resolution: "CANCELLED" | "AWAITING_OTHER_PARTY" | "REVIEW" | null;
  id: string;
  offer_id: string;
  conversation_id: string;
  property_id: string;
  property_title: string;
  commission_per_party: string;
  combined_commission: string;
  buyer_confirmed_at: string;
  seller_confirmed_at: string;
  confirmed_at: string;
}

interface Page<T> {
  items: T[];
  next_offset: number | null;
}

interface NegotiationPage extends Page<NegotiatedOffer> {
  listing: ListingTerms;
  available: boolean;
  active_offer: NegotiatedOffer | null;
  deal: ConfirmedDeal | null;
}

export interface NewOffer extends ListingTerms {
  submission_key: string;
  counter_to_id?: string;
}

export type OfferAction = "accept" | "reject" | "withdraw" | "confirm";

export function useNegotiation(user: User, id: string, live: boolean) {
  return useInfiniteQuery({
    queryKey: [...chatKey(user), "negotiation", id],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) =>
      (
        await api.get<NegotiationPage>(`${conversationPath(id)}/negotiation`, {
          headers: await authorization(user),
          params: { offset: pageParam },
          signal,
        })
      ).data,
    getNextPageParam: (page) => page.next_offset ?? undefined,
    retry: false,
    refetchInterval: live ? 30_000 : 10_000,
  });
}

export async function sendOffer(user: User, id: string, form: NewOffer) {
  return (
    await api.post<NegotiatedOffer>(`${conversationPath(id)}/offers`, form, {
      headers: await authorization(user),
    })
  ).data;
}

export async function respondToOffer(user: User, id: string, offerId: string, action: OfferAction) {
  return (
    await api.patch<NegotiatedOffer>(
      `${conversationPath(id)}/offers/${encodeURIComponent(offerId)}`,
      { action },
      { headers: await authorization(user) },
    )
  ).data;
}

export function useConfirmedDeals(user: User | null) {
  return useInfiniteQuery({
    queryKey: [...chatKey(user), "deals"],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      if (!user) throw new Error("Sign in to view your deals.");
      return (
        await api.get<Page<ConfirmedDeal>>("/deals", {
          headers: await authorization(user),
          params: { offset: pageParam },
          signal,
        })
      ).data;
    },
    getNextPageParam: (page) => page.next_offset ?? undefined,
    enabled: Boolean(user),
    retry: false,
    refetchInterval: 20_000,
  });
}

export function useConfirmedDeal(user: User | null, id: string) {
  return useQuery({
    queryKey: [...chatKey(user), "deal", id],
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Sign in to view your deal.");
      return (
        await api.get<ConfirmedDeal>(`/deals/${encodeURIComponent(id)}`, {
          headers: await authorization(user),
          signal,
        })
      ).data;
    },
    enabled: Boolean(user),
    retry: false,
  });
}

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function dealCurrency(value: string) {
  const [whole, paisa = ""] = value.split(".");
  const formatted = rupees.format(BigInt(whole!));
  return /[1-9]/.test(paisa) ? `${formatted}.${paisa.padEnd(2, "0")}` : formatted;
}

export const displayArea = (value: string) => value.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
