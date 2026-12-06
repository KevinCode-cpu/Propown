import { Link } from "@tanstack/react-router";
import { CheckCircle2, LockKeyhole, ShieldCheck, Wallet } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AccountLayout } from "@/components/marketplace/shell";
import { Empty, SafetyNotice, act } from "@/components/marketplace/shared";
import { dealService, useMarketplace } from "@/services/store";
import {
  commission,
  contactsUnlocked,
  currency,
  mutuallyConfirmed,
  refundPreview,
} from "@/services/rules";
import type { Deal } from "@/services/types";
function Status({ label, done }: { label: string; done: boolean }) {
  return (
    <div className="payment-status">
      <span>{label}</span>
      <span className={`badge ${done ? "" : "gold"}`}>
        {done ? (
          <>
            <CheckCircle2 size={12} />
            Complete
          </>
        ) : (
          "Pending"
        )}
      </span>
    </div>
  );
}
export function DealsPage() {
  const s = useMarketplace();
  const deals = s.deals.filter((d) => d.buyer === s.session?.id || d.seller === s.session?.id);
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <h1>My deals.</h1>
          <p className="subtitle">Negotiated connections—not legally completed sales.</p>
        </div>
      </div>
      {deals.length ? (
        <div className="stack">
          {deals.map((d) => (
            <article className="panel" key={d.id}>
              <div className="flex justify-between gap-4">
                <h3>{s.properties.find((p) => p.id === d.propertyId)?.title}</h3>
                <span className="badge">
                  {d.cancelled
                    ? "Cancelled"
                    : contactsUnlocked(d)
                      ? "Contacts Unlocked"
                      : mutuallyConfirmed(d)
                        ? "Confirmed"
                        : "Awaiting Confirmation"}
                </span>
              </div>
              <div className="details-facts">
                <div>
                  <small>Agreed land value</small>
                  <strong>{currency(d.area * d.price)}</strong>
                </div>
                <div>
                  <small>Agreed area</small>
                  <strong>
                    {d.area} {d.unit}
                  </strong>
                </div>
              </div>
              <Button variant="outline" asChild>
                <Link to="/deals/$dealId" params={{ dealId: d.id }}>
                  View Deal
                </Link>
              </Button>
            </article>
          ))}
        </div>
      ) : (
        <Empty
          title="No negotiated deals yet"
          description="An accepted offer becomes a deal. Both parties must explicitly confirm it."
        >
          <Button asChild>
            <Link to="/messages">Open Messages</Link>
          </Button>
        </Empty>
      )}
    </AccountLayout>
  );
}
export function DealPage({
  id,
  mode = "detail",
}: {
  id: string;
  mode?: "detail" | "payment" | "contact" | "refund";
}) {
  const s = useMarketplace();
  const [reason, setReason] = useState("");
  const [paying, setPaying] = useState(false);
  const d = s.deals.find(
    (d) => d.id === id && (d.buyer === s.session?.id || d.seller === s.session?.id),
  );
  if (!d)
    return (
      <AccountLayout>
        <Empty
          title="Deal unavailable"
          description="This deal does not exist or is not part of your account."
        />
      </AccountLayout>
    );
  const p = s.properties.find((p) => p.id === d.propertyId);
  const unlocked = contactsUnlocked(d);
  const fee = commission(d.area * d.price);
  const buyer = s.session?.id === d.buyer;
  const paid = buyer ? d.buyerPaid : d.sellerPaid;
  const confirmed = buyer ? d.buyerConfirmed : d.sellerConfirmed;
  const refund = refundPreview(d);
  const contacts = unlocked && mode === "contact" ? dealService.contacts(id) : null;
  const title =
    mode === "payment"
      ? "Commission payment."
      : mode === "contact"
        ? "Your direct connection."
        : mode === "refund"
          ? "Cancellation & refund."
          : "Deal details.";
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <div className="eyebrow">Deal {id.toUpperCase()} · Demonstration</div>
          <h1>{title}</h1>
          <p className="subtitle">{p?.title}</p>
        </div>
        <span className="badge">
          {d.cancelled
            ? "Cancelled"
            : unlocked
              ? "Contacts Unlocked"
              : mutuallyConfirmed(d)
                ? "Mutually Confirmed"
                : "Confirmation Pending"}
        </span>
      </div>
      <div className="detail-layout">
        <div className="stack">
          <div className="panel">
            <h3>Agreed terms</h3>
            <div className="detail-price">{currency(d.area * d.price)}</div>
            <div className="details-facts">
              <div>
                <small>Agreed land area</small>
                <strong>
                  {d.area} {d.unit}
                </strong>
              </div>
              <div>
                <small>Agreed price per unit</small>
                <strong>{currency(d.price)}</strong>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              This preliminary negotiated value does not represent a completed property sale.
            </p>
          </div>
          {mode === "detail" && (
            <div className="panel">
              <h3>Mutual confirmation</h3>
              <Status label="Buyer confirmed" done={d.buyerConfirmed} />
              <Status label="Seller confirmed" done={d.sellerConfirmed} />
              {!confirmed && !d.cancelled && (
                <Button
                  className="mt-5"
                  onClick={() =>
                    act(() => dealService.confirm(id), "Your deal confirmation has been recorded")
                  }
                >
                  Confirm Deal
                </Button>
              )}
              {mutuallyConfirmed(d) && (
                <Button asChild className="mt-5">
                  <Link to="/deals/$dealId/payment" params={{ dealId: id }}>
                    Proceed to Commission Payment
                  </Link>
                </Button>
              )}
              <p className="text-xs text-muted-foreground mt-4">
                Both parties must confirm. Agreed terms cannot be changed after mutual confirmation.
              </p>
            </div>
          )}
          {mode === "payment" && (
            <div className="panel">
              <h3>Your commission</h3>
              <div className="detail-price">{currency(fee)}</div>
              <p className="subtitle text-xs mb-5">
                0.05% of {currency(d.area * d.price)} · {buyer ? "Buyer" : "Seller"} fee
              </p>
              <div className="notice mb-5">
                <Wallet />
                <span>
                  This is a simulated payment. No money is charged, no Razorpay order is created and
                  no receipt is issued.
                </span>
              </div>
              <Button
                disabled={paid || !mutuallyConfirmed(d) || paying}
                onClick={() => {
                  setPaying(true);
                  act(
                    () => dealService.pay(id),
                    "Demonstration commission paid. No real money was charged.",
                  );
                  setPaying(false);
                }}
              >
                {paid
                  ? "Demo Commission Paid"
                  : paying
                    ? "Processing Demo Payment…"
                    : "Pay Demo Commission"}
              </Button>
              {!mutuallyConfirmed(d) && (
                <p className="form-error mt-3">
                  Both parties must explicitly confirm before payment.
                </p>
              )}
            </div>
          )}
          {mode === "contact" && (
            <div className="panel">
              <h3>{unlocked ? "Contacts unlocked in demonstration" : "Contacts remain locked"}</h3>
              {contacts ? (
                <>
                  <p className="notice mb-5">
                    These identities are fictional. No real contact data or exact private
                    coordinates are available in this demonstration.
                  </p>
                  {[contacts.buyer, contacts.seller].map((c) => (
                    <div className="payment-status" key={c.name}>
                      <strong>{c.name}</strong>
                      <span>{c.mobile}</span>
                    </div>
                  ))}
                  <p className="subtitle text-xs">
                    Exact location: not provided. Real authorized location disclosure must come from
                    FastAPI.
                  </p>
                </>
              ) : (
                <div className="empty-state">
                  <LockKeyhole />
                  <p>
                    Both parties must confirm the deal and successfully pay before contacts unlock.
                  </p>
                </div>
              )}
              <div className="mt-5">
                <SafetyNotice />
              </div>
            </div>
          )}
          {mode === "refund" && (
            <form
              className="panel"
              onSubmit={(e) => {
                e.preventDefault();
                act(() => dealService.refund(id, reason), "Demonstration refund request recorded");
              }}
            >
              <h3>{d.cancelled ? "Cancellation processed" : "Request cancellation or refund"}</h3>
              <div className="calc-row">
                <span>Your original commission</span>
                <strong>{currency(paid ? fee : 0)}</strong>
              </div>
              <div className="calc-row">
                <span>Applicable deduction</span>
                <strong>{currency(paid ? refund.deduction : 0)}</strong>
              </div>
              <div className="calc-row">
                <span>Expected refund</span>
                <strong>{currency(paid ? refund.amount : 0)}</strong>
              </div>
              <Status label="Buyer refund ticket" done={d.buyerRefund} />
              <Status label="Seller refund ticket" done={d.sellerRefund} />
              <p className="notice my-5">
                {d.refundStatus === "Awaiting Other Party’s Refund Request"
                  ? "Awaiting Other Party’s Refund Request"
                  : d.cancelled
                    ? "Demo cancellation completed. No real refund was transferred."
                    : unlocked
                      ? "Both parties must independently request a refund. Each receives 90% of paid commission after mutual cancellation."
                      : d.buyerPaid || d.sellerPaid
                        ? "The only payer receives 100% of their commission before contact unlocking."
                        : "Neither party has paid. No refund is needed."}
              </p>
              {!d.cancelled && (
                <>
                  <label htmlFor="refund-reason">Cancellation reason</label>
                  <textarea
                    id="refund-reason"
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <Button
                    type="submit"
                    className="mt-4"
                    disabled={buyer ? d.buyerRefund : d.sellerRefund}
                  >
                    {d.buyerPaid || d.sellerPaid
                      ? "Submit Refund Request"
                      : "Cancel Deal & End Chat"}
                  </Button>
                </>
              )}
              <p className="text-xs text-muted-foreground mt-4">
                No fixed refund deadline is promised. The live backend will control eligibility,
                approval and financial execution.
              </p>
            </form>
          )}
          <div className="actions">
            <Button variant="outline" asChild>
              <Link to="/messages/$conversationId" params={{ conversationId: d.conversationId }}>
                Open Chat
              </Link>
            </Button>
            {mode !== "detail" && (
              <Button variant="outline" asChild>
                <Link to="/deals/$dealId" params={{ dealId: id }}>
                  Deal Details
                </Link>
              </Button>
            )}
            {mode !== "refund" && !d.cancelled && (
              <Button variant="ghost" asChild>
                <Link to="/deals/$dealId/refund" params={{ dealId: id }}>
                  Cancel / Request Refund
                </Link>
              </Button>
            )}
          </div>
        </div>
        <aside className="stack">
          <div className="panel">
            <h3>Connection progress</h3>
            <Status label="Buyer payment" done={d.buyerPaid} />
            <Status label="Seller payment" done={d.sellerPaid} />
            <Status label="Contact unlocking" done={unlocked} />
            <div className="notice mt-5">
              <ShieldCheck />
              <span>
                {unlocked
                  ? "Both demonstration payments received. Land is reserved, not automatically sold."
                  : "Contact details stay private until both payments succeed."}
              </span>
            </div>
            <Button variant="outline" className="w-full mt-5" asChild>
              <Link to="/deals/$dealId/contact" params={{ dealId: id }}>
                {unlocked ? "View Unlocked Contacts" : "View Locked Contact Status"}
              </Link>
            </Button>
          </div>
          <div className="panel">
            <h3>Property availability</h3>
            <span className="badge">{p?.status}</span>
            <p className="subtitle text-xs">
              Only explicit seller confirmation marks land sold. No response never means a completed
              sale.
            </p>
            {s.session?.id === d.seller && (
              <Button variant="link" className="mt-4" asChild>
                <Link to="/notifications">Update Availability</Link>
              </Button>
            )}
          </div>
        </aside>
      </div>
    </AccountLayout>
  );
}
