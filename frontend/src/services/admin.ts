import { useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { authorization } from "./accounts";
import { api } from "./api";
import { imagePreview } from "./seller";

export type Section =
  | "users"
  | "listings"
  | "reports"
  | "moderation"
  | "deals"
  | "payments"
  | "disputes"
  | "notifications"
  | "audit";
export type CaseState = "Open" | "In review" | "Resolved" | "Dismissed";
export type Category =
  "misleading" | "duplicate" | "unavailable" | "contact_sharing" | "harassment" | "other";
export type CaseTarget = {
  type: "listing" | "conversation" | "deal";
  id: string;
  messageId?: number | undefined;
};
export interface Receipt {
  id: string;
  state: CaseState;
}
export interface RecordRow {
  id?: string | number;
  name?: string;
  title?: string;
  state?: string;
  district?: string;
  active?: boolean;
  is_admin?: boolean;
  admin_hidden?: boolean;
  owner_id?: string | null;
  area?: number;
  unit?: string;
  status?: string;
  created_at?: string;
  registered_at?: string;
  published?: string;
  confirmed_at?: string;
  event?: string;
  category?: string;
  details?: string;
  reporter_id?: string;
  reported_user_id?: string;
  property_id?: string;
  conversation_id?: string;
  message_id?: number;
  property_title?: string;
  total_value?: string;
  commission_per_party?: string;
  resolution?: string;
  refund_policy?: string;
  unlocked_at?: string;
  deal_id?: string;
  provider?: string;
  party?: string;
  amount_paise?: number;
  order_id?: string;
  payment_id?: string;
  bank_reference?: string;
  refund_status?: string;
  refund_paise?: number;
  deduction_paise?: number;
  provider_ref?: string;
  refund_updated_at?: string;
  verified_at?: string;
  sender_id?: string;
  recipient_id?: string;
  request_id?: string;
  activity_at?: string;
  read_at?: string;
  reminder_count?: number;
  answer?: string;
  resulting_status?: string;
  closed_at?: string;
  actor_id?: string;
  action?: string;
  target_id?: string;
  reason?: string;
}
interface Page {
  items: RecordRow[];
  next_offset: number | null;
}
interface Overview {
  registered_users: number;
  public_listings: number;
  reserved_listings: number;
  sold_listings: number;
  confirmed_deals: number;
  pending_reports: number;
  open_disputes: number;
  finance: {
    provider: string;
    gross_paise: string;
    refunded_paise: string;
    deductions_paise: string;
  }[];
}
export interface ListingReview {
  listing: RecordRow & { description: string };
  photos: string[];
  duplicates: (RecordRow & { overlap: number })[];
}
export interface DealReview {
  deal: RecordRow;
  payments: RecordRow[];
  tickets: { party: string; created_at: string }[];
  disputes: Receipt[];
}
export interface Evidence {
  text: string;
  moderated_at: string | null;
}
export const adminKey = (user: User | null) => ["admin", user?.uid];
const adminPath = (path: string) => "/admin/" + path;

export function useAdminQuery<T>(
  user: User,
  path: string,
  parameters?: Record<string, string | number>,
  enabled = true,
) {
  return useQuery({
    queryKey: [...adminKey(user), path, parameters],
    queryFn: async ({ signal }) =>
      (
        await api.get<T>(adminPath(path), {
          params: parameters,
          signal,
          headers: await authorization(user),
        })
      ).data,
    retry: false,
    enabled,
    gcTime: 0,
  });
}
export const useAdminOverview = (user: User) => useAdminQuery<Overview>(user, "overview");
export const useAdminRecords = (
  user: User,
  section: Section,
  search: string,
  state: string,
  offset: number,
) => useAdminQuery<Page>(user, "records/" + section, { search, state, offset });
export function useAdminPhoto(user: User, listing: string, photo: string) {
  return useQuery({
    queryKey: [...adminKey(user), "listing-photo", listing, photo],
    queryFn: async ({ signal }) => {
      const result = await api.get<Blob>(
        adminPath(`listings/${encodeURIComponent(listing)}/photos/${photo}`),
        {
          signal,
          headers: await authorization(user),
          responseType: "blob",
        },
      );
      return imagePreview(result.data);
    },
    retry: false,
    gcTime: 0,
  });
}

export async function changeAdminRecord(
  user: User,
  path: string,
  body: Record<string, string | boolean>,
) {
  await api.patch(adminPath(path), body, { headers: await authorization(user) });
}

export async function submitCase(
  user: User,
  target: CaseTarget,
  details: string,
  category: Category,
) {
  const id = encodeURIComponent(target.id);
  const path = {
    listing: `/properties/${id}/reports`,
    conversation: `/conversations/${id}/reports`,
    deal: `/deals/${id}/disputes`,
  }[target.type];
  const body =
    target.type === "deal" ? { details } : { details, category, message_id: target.messageId };
  return (await api.post<Receipt>(path, body, { headers: await authorization(user) })).data;
}

export function useOwnDisputes(user: User | null, id: string) {
  return useQuery({
    queryKey: ["deal-disputes", user?.uid, id],
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Sign in to view your support cases.");
      return (
        await api.get<Receipt[]>(`/deals/${encodeURIComponent(id)}/disputes`, {
          headers: await authorization(user),
          signal,
        })
      ).data;
    },
    enabled: Boolean(user),
    retry: false,
    refetchInterval: 20_000,
  });
}
