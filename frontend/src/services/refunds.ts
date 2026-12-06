import { useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { authorization } from "./accounts";
import { api } from "./api";
import { chatKey } from "./chat";

export type RefundAction = "cancel" | "ticket" | "review";
export interface RefundOverview {
  state: "OPEN" | "AWAITING_OTHER_PARTY" | "REVIEW" | "CANCELLED";
  party: "buyer" | "seller";
  provider: "disabled" | "local_test" | "razorpay_test" | "razorpay_live" | "manual_upi";
  policy: "FULL" | "MUTUAL" | "REVIEW";
  tickets: ("buyer" | "seller")[];
  action: RefundAction | null;
  deadline: string | null;
  own_refund: {
    original_paise: number;
    deduction_paise: number;
    amount_paise: number;
    status: "QUEUED" | "PENDING" | "PROCESSED" | "FAILED" | "REVIEW";
    provider_ref: string | null;
  } | null;
}

const path = (id: string) => `/deals/${encodeURIComponent(id)}/refunds`;
export const refundKey = (user: User | null, id: string) => [...chatKey(user), "refunds", id];

export function useRefunds(user: User | null, id: string) {
  return useQuery({
    queryKey: refundKey(user, id),
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Sign in to see your refund.");
      return (
        await api.get<RefundOverview>(path(id), { headers: await authorization(user), signal })
      ).data;
    },
    enabled: Boolean(user),
    retry: false,
    refetchInterval: 5000,
  });
}

export async function requestRefund(user: User, id: string, action: RefundAction) {
  return (
    await api.post<RefundOverview>(path(id), { action }, { headers: await authorization(user) })
  ).data;
}
