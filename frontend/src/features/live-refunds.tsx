import { useQueryClient } from "@tanstack/react-query";
import { DealDisputes } from "./report-case";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { AccountLayout } from "@/components/marketplace/shell";
import { Dialog } from "@/components/marketplace/shared";
import { Button } from "@/components/ui/button";
import { apiError, usePhoneUser } from "@/services/accounts";
import { refreshChat } from "@/services/chat";
import { refreshInterest } from "@/services/interest";
import { dealCurrency } from "@/services/negotiation";
import { requestRefund, refundKey, useRefunds, type RefundAction } from "@/services/refunds";

const titles = { cancel: "Cancel deal", ticket: "Request refund", review: "Request review" };
const policyText = {
  FULL: "Cancelling closes the deal and its chat. Anyone who paid a commission before contact unlock receives a full refund.",
  MUTUAL:
    "Both participants must request a refund independently. When both tickets arrive, each receives 90% of their paid commission. Propown retains 10%.",
  REVIEW: "The payment history needs individual review before a refund amount can be determined.",
};
const states = {
  OPEN: "Deal open",
  CANCELLED: "Deal cancelled",
  AWAITING_OTHER_PARTY: "Awaiting the other party",
  REVIEW: "Awaiting individual review",
};
const outcomes = {
  QUEUED: "Approved and queued",
  PENDING: "Processing with Razorpay",
  PROCESSED: "Refund processed",
  FAILED: "Gateway refund failed. Your refund reference is available for support.",
  REVIEW: "Payment records require individual review.",
};
const rupees = (paise: number) => {
  const value = BigInt(paise);
  return dealCurrency(`${value / 100n}.${String(value % 100n).padStart(2, "0")}`);
};

export function LiveRefundPage({ id }: { id: string }) {
  const user = usePhoneUser();
  const query = useRefunds(user, id);
  const cache = useQueryClient();
  const [confirmation, setConfirmation] = useState<RefundAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const data = query.data;
  const record = data?.own_refund;

  async function submit(action: RefundAction) {
    if (!user || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await requestRefund(user, id, action);
      cache.setQueryData(refundKey(user, id), result);
      await Promise.all([refreshChat(cache, user), refreshInterest(cache, user)]);
    } catch (failure) {
      setError(apiError(failure, "Your request could not be submitted. Please try again."));
      await query.refetch();
    } finally {
      setBusy(false);
      setConfirmation(null);
    }
  }

  return (
    <AccountLayout>
      <div className="page-heading">
        <h1>Cancellation and refunds.</h1>
        <Button variant="outline" asChild>
          <Link to="/deals/$dealId" params={{ dealId: id }}>
            Back to Deal
          </Link>
        </Button>
      </div>
      {query.isPending && <p role="status">Checking your deal…</p>}
      {query.isError && (
        <div role="alert">
          {apiError(query.error, "Could not load the refund status.")}{" "}
          <Button variant="link" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {data && (
        <section className="panel space-y-4">
          <h2 className="font-semibold">{states[data.state]}</h2>
          {data.state !== "CANCELLED" && <p>{policyText[data.policy]}</p>}
          {data.policy === "MUTUAL" && (
            <p>
              Buyer ticket · {data.tickets.includes("buyer") ? "Received" : "Pending"}
              <br />
              Seller ticket · {data.tickets.includes("seller") ? "Received" : "Pending"}
            </p>
          )}
          {data.deadline && (
            <p>
              Standard refund requests close{" "}
              {new Date(data.deadline).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST.
            </p>
          )}
          {record && (
            <div className="space-y-2">
              <h3 className="font-semibold">{outcomes[record.status]}</h3>
              <dl className="space-y-1">
                {[
                  ["Commission paid", record.original_paise],
                  ["Deduction", record.deduction_paise],
                  ["Your refund", record.amount_paise],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4">
                    <dt>{label}</dt>
                    <dd>{rupees(Number(value))}</dd>
                  </div>
                ))}
              </dl>
              {record.provider_ref && (
                <p className="text-sm break-all">
                  Refund reference ·{" "}
                  {data.provider === "manual_upi"
                    ? record.provider_ref.replace(/^upi_/, "")
                    : record.provider_ref}
                </p>
              )}
              {data.provider === "manual_upi" && record.status === "QUEUED" && (
                <p className="subtitle">
                  An administrator will send the approved UPI refund and record its bank reference.
                </p>
              )}
            </div>
          )}
          {data.state === "CANCELLED" && !record && (
            <p>Your account has no commission refund on record.</p>
          )}
          {data.provider === "local_test" && (
            <p className="subtitle">Local payment simulation. No money moves.</p>
          )}
          {data.provider === "razorpay_test" && (
            <p className="subtitle">Razorpay Test Mode. No money moves.</p>
          )}
          <p className="text-xs text-muted-foreground break-all">Deal reference · {id}</p>
          {data.action && (
            <Button variant="outline" disabled={busy} onClick={() => setConfirmation(data.action)}>
              {titles[data.action]}
            </Button>
          )}
        </section>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {data && <DealDisputes id={id} />}
      {confirmation && data && (
        <Dialog title={titles[confirmation]} onClose={() => !busy && setConfirmation(null)}>
          <p>
            {confirmation === "review"
              ? "Send this deal for individual review of its commissions and refund eligibility."
              : policyText[data.policy]}
          </p>
          <div className="actions">
            <Button variant="outline" disabled={busy} onClick={() => setConfirmation(null)}>
              Go back
            </Button>
            <Button disabled={busy} onClick={() => void submit(confirmation)}>
              {busy ? "Submitting…" : "Confirm request"}
            </Button>
          </div>
        </Dialog>
      )}
    </AccountLayout>
  );
}
