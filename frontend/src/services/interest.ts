import { useInfiniteQuery, useQuery, type QueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { authorization } from "./accounts";
import { api } from "./api";

export type InterestDirection = "sent" | "received";
export type InterestDecision = "Accepted" | "Rejected" | "Withdrawn";
export type InterestStatus = InterestDecision | "Pending" | "Closed";

export interface InterestRequest {
  id: string;
  property_id: string;
  property_title: string;
  property_available: boolean;
  conversation_id: string | null;
  direction: InterestDirection;
  status: InterestStatus;
  created_at: string;
  updated_at: string;
}

interface ListingInterest {
  can_send: boolean;
  reason: "own_listing" | "unavailable" | "open_request" | null;
  latest: InterestRequest | null;
}

export type AvailabilityAnswer = "available" | "in_progress" | "sold";

export interface InterestNotification {
  availability?: {
    property_id: string;
    district: string;
    area: number;
    unit: string;
    status: string;
    reminder_count: number;
    closed: boolean;
    answer: AvailabilityAnswer | null;
    resulting_status: string | null;
  } | null;
  id: string;
  property_title: string;
  direction: InterestDirection;
  deal_id: string | null;
  event: InterestStatus | "RefundTicket" | "DealClosed" | "RefundReview" | "Availability";
  created_at: string;
  read: boolean;
}

interface Conversation {
  id: string;
  property_id: string;
  property_title: string;
  property_available: boolean;
  counterpart: "Buyer" | "Seller";
  created_at: string;
}

interface Page<T> {
  items: T[];
  next_offset: number | null;
}

const rootKey = (user: User | null) => ["interest", user?.uid] as const;

export const listingInterestKey = (user: User | null, propertyId: string) =>
  [...rootKey(user), "by-property", propertyId] as const;

export const refreshInterest = (queryClient: QueryClient, user: User) =>
  queryClient.invalidateQueries({ queryKey: rootKey(user) });

export function useListingInterest(user: User | null, propertyId: string) {
  return useQuery({
    queryKey: listingInterestKey(user, propertyId),
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Sign in to manage interest requests.");
      return (
        await api.get<ListingInterest>(
          `/interest-requests/by-property/${encodeURIComponent(propertyId)}`,
          { headers: await authorization(user), signal },
        )
      ).data;
    },
    enabled: Boolean(user),
    retry: false,
  });
}

export function useInterestInbox(user: User | null, direction: InterestDirection) {
  return useInfiniteQuery({
    queryKey: [...rootKey(user), "inbox", direction],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<Page<InterestRequest>> => {
      if (!user) throw new Error("Sign in to manage interest requests.");
      return (
        await api.get<Page<InterestRequest>>("/interest-requests", {
          params: { direction, offset: pageParam },
          headers: await authorization(user),
          signal,
        })
      ).data;
    },
    getNextPageParam: (lastPage) => lastPage.next_offset ?? undefined,
    enabled: Boolean(user),
    refetchInterval: 20_000,
    retry: false,
  });
}

export async function sendInterest(user: User, propertyId: string, submissionKey: string) {
  return (
    await api.post<InterestRequest>(
      "/interest-requests",
      { property_id: propertyId, submission_key: submissionKey },
      { headers: await authorization(user) },
    )
  ).data;
}

export async function decideInterest(user: User, id: string, status: InterestDecision) {
  return (
    await api.patch<InterestRequest>(
      `/interest-requests/${id}`,
      { status },
      { headers: await authorization(user) },
    )
  ).data;
}

export function useInterestConversation(user: User | null, id: string) {
  return useQuery({
    queryKey: [...rootKey(user), "conversation", id],
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Sign in to view your conversation.");
      return (
        await api.get<Conversation>(`/conversations/${encodeURIComponent(id)}`, {
          headers: await authorization(user),
          signal,
        })
      ).data;
    },
    enabled: Boolean(user),
    retry: false,
  });
}

export function useInterestNotifications(user: User | null) {
  return useInfiniteQuery({
    queryKey: [...rootKey(user), "notifications"],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<Page<InterestNotification>> => {
      if (!user) throw new Error("Sign in to see your notifications.");
      return (
        await api.get<Page<InterestNotification>>("/notifications", {
          params: { offset: pageParam },
          headers: await authorization(user),
          signal,
        })
      ).data;
    },
    getNextPageParam: (lastPage) => lastPage.next_offset ?? undefined,
    enabled: Boolean(user),
    refetchInterval: 20_000,
    retry: false,
  });
}

export function useUnreadInterest(user: User | null) {
  return useQuery({
    queryKey: [...rootKey(user), "unread"],
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Sign in to see your notifications.");
      return (
        await api.get<{ count: number }>("/notifications/unread-count", {
          headers: await authorization(user),
          signal,
        })
      ).data.count;
    },
    enabled: Boolean(user),
    refetchInterval: 20_000,
    retry: false,
  });
}

export async function checkAvailability(user: User, id: string) {
  return (
    await api.post<InterestNotification>(
      `/seller/properties/${encodeURIComponent(id)}/availability-check`,
      null,
      { headers: await authorization(user) },
    )
  ).data;
}

export async function answerAvailability(user: User, id: string, answer: AvailabilityAnswer) {
  return (
    await api.post<InterestNotification>(
      `/notifications/${encodeURIComponent(id)}/availability`,
      { answer },
      { headers: await authorization(user) },
    )
  ).data;
}

export async function readInterestNotifications(user: User, id?: string) {
  const path = id ? `/notifications/${id}/read` : "/notifications/read-all";
  await api.patch(path, null, { headers: await authorization(user) });
}
