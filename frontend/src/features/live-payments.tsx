import { useQueryClient } from "@tanstack/react-query";
import { ClientOnly, Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { lazy, Suspense, useState } from "react";
import { Empty } from "@/components/marketplace/shared";
import { AccountLayout } from "@/components/marketplace/shell";
import { Button } from "@/components/ui/button";
import { apiError, usePhoneUser } from "@/services/accounts";
import { commissionCheckoutPaused } from "@/services/mode";
import {
  createCheckoutOrder,
  loadCheckout,
  openCheckout,
  paymentKey,
  refreshDealPayment,
  simulateDealPayment,
  startUpiPayment,
  submitCheckoutProof,
  submitUpiReference,
  useDealContact,
  useDealPayments,
  type PaymentOverview,
  type PaymentStatus,
  type UpiInstructions,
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

function ManualUpiPayment({
  user,
  id,
  commission,
  status,
}: {
  user: User;
  id: string;
  commission: string;
  status: PaymentOverview;
}) {
  const cache = useQueryClient();
  const [details, setDetails] = useState<UpiInstructions>();
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ownStatus = status.party === "buyer" ? status.buyer_status : status.seller_status;

  async function run(action: "start" | "submit") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "start") {
        const payment = await startUpiPayment(user, id);
        cache.setQueryData(paymentKey(user, id), payment.overview);
        setDetails(payment);
      } else {
        const payment = await submitUpiReference(user, id, reference.trim());
        cache.setQueryData(paymentKey(user, id), payment);
        setReference("");
        setDetails(undefined);
      }
    } catch (failure) {
      setError(apiError(failure, "The UPI payment details could not be updated."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {ownStatus === "PROCESSING" && status.own_bank_reference && (
        <p role="status">
          Your UPI reference {status.own_bank_reference} is awaiting bank verification.
        </p>
      )}
      {ownStatus === "FAILED" && (
        <p className="subtitle">
          The submitted reference could not be verified. Check the transfer details before
          submitting another reference.
        </p>
      )}
      {status.can_checkout &&
        (details ? (
          <div className="space-y-3">
            <p>
              Scan with your UPI app and pay <strong>{commission}</strong> to Propown. If you
              already paid, submit your bank reference below.
            </p>
            <img
              className="w-52 max-w-full rounded bg-white"
              src={`data:image/png;base64,${details.qr_png_base64}`}
              alt="Propown commission payment UPI QR code"
            />
            <p className="break-all text-sm">
              Receiving UPI ID <strong>{details.payee_id}</strong>
            </p>
          </div>
        ) : (
          <Button disabled={busy} onClick={() => void run("start")}>
            Show UPI payment instructions
          </Button>
        ))}
      {status.can_submit_upi_reference && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run("submit");
          }}
        >
          <label className="block">
            12-digit UPI bank reference (UTR or RRN)
            <input
              required
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9]{12}"
              maxLength={12}
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
          </label>
          <Button type="submit" disabled={busy || !/^[0-9]{12}$/.test(reference)}>
            Submit for verification
          </Button>
        </form>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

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
  const canCheckout = !commissionCheckoutPaused && status?.can_checkout;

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

  if (
    commissionCheckoutPaused &&
    status?.buyer_status === "UNPAID" &&
    status.seller_status === "UNPAID"
  ) {
    return <p className="subtitle">Commission collection is paused. Continue in Propown chat.</p>;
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
          {status.has_simulated_payments && (
            <p className="subtitle">
              This deal contains simulated payments. No money was collected for those payments.
            </p>
          )}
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
          {status.provider === "manual_upi" && (
            <ManualUpiPayment
              user={user}
              id={id}
              commission={commission}
              status={{ ...status, can_checkout: Boolean(canCheckout) }}
            />
          )}
          {status.provider !== "manual_upi" && (canCheckout || status.can_refresh) && (
            <div className="actions">
              {canCheckout && (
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
          {status.provider === "local_test" && canCheckout && (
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
          description={
            commissionCheckoutPaused
              ? "You can continue the conversation in Propown chat."
              : "Both commissions must be verified before you can see personal contact details."
          }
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
