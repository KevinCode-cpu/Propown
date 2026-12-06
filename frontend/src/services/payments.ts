import { useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { authorization } from "./accounts";
import { api } from "./api";
import { chatKey } from "./chat";
import type { Boundary, Coordinates } from "./types";

export type PaymentStatus =
  "UNPAID" | "PROCESSING" | "FAILED" | "PAID" | "PARTIALLY_REFUNDED" | "REFUNDED";

export interface PaymentOverview {
  provider: "disabled" | "local_test" | "razorpay_test" | "razorpay_live" | "manual_upi";
  party: "buyer" | "seller";
  buyer_status: PaymentStatus;
  seller_status: PaymentStatus;
  can_checkout: boolean;
  can_refresh: boolean;
  checkout_message: string | null;
  unlocked_at: string | null;
  own_bank_reference: string | null;
  can_submit_upi_reference: boolean;
  has_simulated_payments: boolean;
}

export interface UpiInstructions {
  payee_id: string;
  qr_png_base64: string;
  amount_paise: number;
  overview: PaymentOverview;
}

interface DealContact {
  name: string;
  mobile: string | null;
  email: string | null;
  role: "buyer" | "seller";
  exact_location: Coordinates | null;
  boundary: Boundary | null;
  unlocked_at: string;
}

interface CheckoutOrder {
  order_id: string;
  key_id: string;
  amount_paise: number;
  currency: "INR";
}

interface CheckoutProof {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: "INR";
  name: string;
  description: string;
  config: {
    display: {
      blocks: { upi: { name: string; instruments: { method: "upi" }[] } };
      sequence: string[];
      preferences: { show_default_blocks: boolean };
    };
  };
  handler: (proof: CheckoutProof) => void;
  modal: { ondismiss: () => void };
}

interface RazorpayCheckout {
  on: (event: "payment.failed", callback: () => void) => void;
  open: () => void;
}

type CheckoutConstructor = new (options: RazorpayOptions) => RazorpayCheckout;

const dealPath = (id: string) => `/deals/${encodeURIComponent(id)}`;
export const paymentKey = (user: User | null, id: string) => [...chatKey(user), "payments", id];

export function useDealPayments(user: User | null, id: string) {
  return useQuery({
    queryKey: paymentKey(user, id),
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Sign in to view commission payments.");
      return (
        await api.get<PaymentOverview>(`${dealPath(id)}/payments`, {
          headers: await authorization(user),
          signal,
        })
      ).data;
    },
    enabled: Boolean(user),
    retry: false,
    refetchInterval: 4_000,
  });
}

export function useDealContact(user: User | null, id: string, unlocked: boolean) {
  return useQuery({
    queryKey: [...chatKey(user), "deal-contact", id],
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Sign in to view authorized contact details.");
      return (
        await api.get<DealContact>(`${dealPath(id)}/contact`, {
          headers: await authorization(user),
          signal,
        })
      ).data;
    },
    enabled: Boolean(user) && unlocked,
    retry: false,
    gcTime: 0,
  });
}

export async function createCheckoutOrder(user: User, id: string) {
  return (
    await api.post<CheckoutOrder>(`${dealPath(id)}/payments/order`, undefined, {
      headers: await authorization(user),
    })
  ).data;
}

export async function startUpiPayment(user: User, id: string) {
  return (
    await api.post<UpiInstructions>(`${dealPath(id)}/payments/upi/start`, undefined, {
      headers: await authorization(user),
    })
  ).data;
}

export async function submitUpiReference(user: User, id: string, reference: string) {
  return (
    await api.post<PaymentOverview>(
      `${dealPath(id)}/payments/upi/reference`,
      { reference },
      {
        headers: await authorization(user),
      },
    )
  ).data;
}

export async function submitCheckoutProof(user: User, id: string, proof: CheckoutProof) {
  return (
    await api.post<PaymentOverview>(`${dealPath(id)}/payments/verify`, proof, {
      headers: await authorization(user),
    })
  ).data;
}

export async function refreshDealPayment(user: User, id: string) {
  return (
    await api.post<PaymentOverview>(`${dealPath(id)}/payments/refresh`, undefined, {
      headers: await authorization(user),
    })
  ).data;
}

export async function simulateDealPayment(user: User, id: string) {
  return (
    await api.post<PaymentOverview>(`${dealPath(id)}/payments/simulate`, undefined, {
      headers: await authorization(user),
    })
  ).data;
}

let loadingCheckout: Promise<CheckoutConstructor> | undefined;

export function loadCheckout(): Promise<CheckoutConstructor> {
  const browser = window as Window & { Razorpay?: CheckoutConstructor };
  if (browser.Razorpay) return Promise.resolve(browser.Razorpay);
  loadingCheckout ??= new Promise<CheckoutConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    function failed() {
      clearTimeout(timeout);
      script.remove();
      loadingCheckout = undefined;
      reject(new Error("Razorpay Checkout could not be loaded. Please try again."));
    }
    const timeout = window.setTimeout(failed, 12_000);
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => {
      clearTimeout(timeout);
      if (browser.Razorpay) resolve(browser.Razorpay);
      else failed();
    };
    script.onerror = failed;
    document.head.append(script);
  });
  return loadingCheckout;
}

export function openCheckout(
  Checkout: CheckoutConstructor,
  order: CheckoutOrder,
  onFailure: () => void,
): Promise<CheckoutProof | null> {
  return new Promise((resolve) => {
    const checkout = new Checkout({
      key: order.key_id,
      order_id: order.order_id,
      amount: order.amount_paise,
      currency: order.currency,
      name: "Propown",
      description: order.key_id.startsWith("rzp_live_")
        ? "Platform commission"
        : "Test commission payment",
      config: {
        display: {
          blocks: { upi: { name: "Pay via UPI", instruments: [{ method: "upi" }] } },
          sequence: ["block.upi"],
          preferences: { show_default_blocks: true },
        },
      },
      handler: resolve,
      modal: { ondismiss: () => resolve(null) },
    });
    checkout.on("payment.failed", onFailure);
    checkout.open();
  });
}
