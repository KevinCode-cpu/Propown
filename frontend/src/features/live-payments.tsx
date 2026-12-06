import { useQueryClient } from "@tanstack/react-query";
import { ClientOnly, Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { lazy, Suspense, useState } from "react";
import { Empty } from "@/components/marketplace/shared";
import { AccountLayout } from "@/components/marketplace/shell";
import { Button } from "@/components/ui/button";
import { apiError, usePhoneUser } from "@/services/accounts";
import {
  createCheckoutOrder,
  loadCheckout,
  openCheckout,
  paymentKey,
  refreshDealPayment,
  simulateDealPayment,
  submitCheckoutProof,
  useDealContact,
  useDealPayments,
  type PaymentStatus,
} from "@/services/payments";

const PropertyMap = lazy(() => import("@/components/marketplace/map"));
const statuses: Record<PaymentStatus, string> = {
  UNPAID: "Unpaid",
  PROCESSING: "Awaiting verification",
  FAILED: "Payment failed",
  PAID: "Verified",
  PARTIALLY_REFUNDED: "Partially refunded",
  REFUNDED: "Refunded",
};

export function LiveDealPayments({
  user,
  id,
  commission,
}: {
  user: User;
  id: string;
  commission: string;
}) {
  const query = useDealPayments(user, id);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const status = query.data;

  async function run(action: "pay" | "refresh") {
    if (busy || !status) return;
    setBusy(true);
    setError("");
    try {
      if (action === "refresh") {
        const summary = await refreshDealPayment(user, id);
        queryClient.setQueryData(paymentKey(user, id), summary);
      } else if (status.provider === "local_test") {
        const summary = await simulateDealPayment(user, id);
        queryClient.setQueryData(paymentKey(user, id), summary);
      } else {
        const Checkout = await loadCheckout();
        const order = await createCheckoutOrder(user, id);
        const proof = await openCheckout(Checkout, order, () => {
          setError("Checkout reported a failed attempt. You can retry in the payment window.");
        });
        if (proof) setError("");
        const summary = proof
          ? await submitCheckoutProof(user, id, proof)
          : await refreshDealPayment(user, id);
        queryClient.setQueryData(paymentKey(user, id), summary);
      }
    } catch (failure) {
      setError(
        apiError(failure, "The payment could not be verified. Check its status and try again."),
      );
    } finally {
      await query.refetch();
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 border-t border-border pt-4" aria-label="Commission payments">
      <h3 className="font-semibold">Commission payments</h3>
      {!status && query.isPending && <p role="status">Checking payments…</p>}
      {!status && query.isError && (
        <div className="actions">
          <p className="form-error" role="alert">
            {apiError(query.error, "Payments could not be loaded.")}
          </p>
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {status && (
        <>
          <div className="payment-status">
            <span>Buyer{status.party === "buyer" ? " (you)" : ""}</span>
            <span className="badge">{statuses[status.buyer_status]}</span>
          </div>
          <div className="payment-status">
            <span>Seller{status.party === "seller" ? " (you)" : ""}</span>
            <span className="badge">{statuses[status.seller_status]}</span>
          </div>
          {status.unlocked_at ? (
            <Button asChild>
              <Link to="/deals/$dealId/contact" params={{ dealId: id }}>
                View Contact Details
              </Link>
            </Button>
          ) : (
            !status.checkout_message && (
              <p className="subtitle">
                Contact details unlock after both commissions are verified.
              </p>
            )
          )}
          {status.checkout_message && <p className="subtitle">{status.checkout_message}</p>}
          {(status.can_checkout || status.can_refresh) && (
            <div className="actions">
              {status.can_checkout && (
                <Button disabled={busy} onClick={() => void run("pay")}>
                  {status.provider === "local_test"
                    ? "Simulate Test Payment"
                    : status.provider === "razorpay_live"
                      ? `Pay ${commission} with Razorpay`
                      : `Pay ${commission} in Razorpay Test`}
                </Button>
              )}
              {status.can_refresh && (
                <Button variant="outline" disabled={busy} onClick={() => void run("refresh")}>
                  Check Payment Status
                </Button>
              )}
            </div>
          )}
          {status.provider === "local_test" && status.can_checkout && (
            <p className="text-xs text-muted-foreground">
              Local simulation. No money is collected.
            </p>
          )}
          {busy && (
            <p role="status" className="subtitle">
              Checking your payment…
            </p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function LiveDealContact({ id }: { id: string }) {
  const user = usePhoneUser();
  const payment = useDealPayments(user, id);
  const unlocked = Boolean(payment.data?.unlocked_at);
  const result = useDealContact(user, id, unlocked);
  const contact = unlocked ? result.data : undefined;
  const [showMap, setShowMap] = useState(false);

  return (
    <AccountLayout>
      <div className="page-heading">
        <h1>Deal contact details.</h1>
        <Button variant="outline" asChild>
          <Link to="/deals/$dealId" params={{ dealId: id }}>
            Back to Deal
          </Link>
        </Button>
      </div>
      {(payment.isPending || (unlocked && result.isPending)) && (
        <p role="status">Checking contact access…</p>
      )}
      {(payment.isError || (unlocked && result.isError)) && (
        <Empty
          title="Contact details unavailable"
          description={apiError(payment.error ?? result.error, "Try again in a moment.")}
        >
          <Button
            variant="outline"
            onClick={() => void (unlocked ? result.refetch() : payment.refetch())}
          >
            Retry
          </Button>
        </Empty>
      )}
      {payment.data && !unlocked && (
        <Empty
          title="Contact details are locked"
          description="Both commissions must be verified before you can see personal contact details."
        />
      )}
      {contact && (
        <section className="panel space-y-4">
          <h2 className="font-semibold">{contact.role === "buyer" ? "Buyer" : "Seller"}</h2>
          <p>{contact.name}</p>
          {contact.mobile && (
            <a className="font-semibold text-primary" href={`tel:${contact.mobile}`}>
              {contact.mobile}
            </a>
          )}
          {contact.email && (
            <a
              className="font-semibold text-primary break-all"
              href={`mailto:${encodeURIComponent(contact.email).replace("%40", "@")}`}
            >
              {contact.email}
            </a>
          )}
          {contact.exact_location && (
            <div className="space-y-2">
              <h3 className="font-semibold">Exact property location</h3>
              <p>{contact.exact_location.join(", ")}</p>
              <Button size="sm" variant="outline" onClick={() => setShowMap(!showMap)}>
                {showMap ? "Hide Map" : "Show Map"}
              </Button>
              {showMap && (
                <ClientOnly>
                  <Suspense fallback={<p role="status">Loading the map…</p>}>
                    <PropertyMap
                      center={contact.exact_location}
                      boundary={contact.boundary}
                      exactCenter
                      zoom={17}
                      showTiles={false}
                    />
                  </Suspense>
                </ClientOnly>
              )}
            </div>
          )}
        </section>
      )}
    </AccountLayout>
  );
}
