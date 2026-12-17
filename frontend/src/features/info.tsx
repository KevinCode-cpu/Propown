import { Link } from "@tanstack/react-router";
import { ArrowRight, Mail, ShieldCheck, Wallet } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SafetyNotice, act } from "@/components/marketplace/shared";
import { commission, currency, units } from "@/services/rules";
import { supportService, useMarketplace } from "@/services/store";
import { commissionCheckoutPaused, isDemoMode } from "@/services/mode";
import { supportEmail, supportEmailHref } from "@/lib/support";
export function CommissionPage() {
  const [area, setArea] = useState(20);
  const [price, setPrice] = useState(100000);
  const value = area * price;
  const fee = commission(value);
  if (commissionCheckoutPaused) {
    return (
      <main className="page-main container">
        <div className="page-heading">
          <div>
            <h1>Commission and refunds</h1>
            <p className="subtitle">Propown is currently pausing commission collection.</p>
          </div>
        </div>
        <Button variant="outline" asChild>
          <Link to="/help">Get help with a previous payment</Link>
        </Button>
      </main>
    );
  }
  return (
    <main className="page-main container">
      <div className="page-heading">
        <div>
          <h1>Commission and refunds</h1>
          <p className="subtitle">The buyer and seller each pay 0.05% of the agreed land price.</p>
        </div>
      </div>
      <div className="calculator-layout">
        <div>
          <h2>Calculate the commission</h2>
          <p className="subtitle mb-7">
            Enter the plot size and the agreed price per unit to estimate your Propown commission.
          </p>
          <div className="form-field">
            <label htmlFor="calc-unit">Measurement unit</label>
            <select id="calc-unit">
              {units.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </div>
          <div className="field-grid">
            <div className="form-field">
              <label htmlFor="calc-area">Land area</label>
              <input
                id="calc-area"
                type="number"
                min="0"
                value={area}
                onChange={(e) => setArea(Math.max(0, Number(e.target.value)))}
              />
            </div>
            <div className="form-field">
              <label htmlFor="calc-price">Price per unit (₹)</label>
              <input
                id="calc-price"
                type="number"
                min="0"
                value={price}
                onChange={(e) => setPrice(Math.max(0, Number(e.target.value)))}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            No conversion is applied. Katha and Bigha sizes depend on region.
          </p>
        </div>
        <div className="calculator-summary">
          <Wallet className="text-primary mb-5" />
          <p className="text-xs">Total land value</p>
          <div className="detail-price" data-testid="land-value">
            {currency(value)}
          </div>
          <div className="calc-row">
            <span>Buyer commission · 0.05%</span>
            <strong data-testid="buyer-commission">{currency(fee)}</strong>
          </div>
          <div className="calc-row">
            <span>Seller commission · 0.05%</span>
            <strong>{currency(fee)}</strong>
          </div>
          <div className="calc-row">
            <span>Combined platform fee</span>
            <strong>{currency(fee * 2)}</strong>
          </div>
          <p className="text-xs text-muted-foreground mt-5">
            Pay only after both parties explicitly confirm the same deal. Contacts remain locked
            until both pay.
          </p>
        </div>
      </div>
      <div className="prose">
        <h2>Cancellation & refunds</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Situation</th>
                <th>Refund rule</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Neither party paid</td>
                <td>Cancel the deal and chat. No refund is needed.</td>
              </tr>
              <tr>
                <td>Only one party paid, contacts locked</td>
                <td>100% of paid commission refunded; no deduction.</td>
              </tr>
              <tr>
                <td>Both paid and contacts unlocked</td>
                <td>Both parties independently submit tickets. Refund 90% per party.</td>
              </tr>
              <tr>
                <td>Only one ticket after unlocking</td>
                <td>Awaiting the other party; no automatic refund.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          A ₹1,000 commission has a ₹100 deduction and a ₹900 refund after mutual cancellation. The
          10% deduction applies to commission—not the land value. Real refunds and eligibility are
          controlled by the future payment service; no fixed refund deadline is promised.
        </p>
        <details>
          <summary>Does Propown handle the land payment?</summary>
          <p>
            No. Inspection, document verification, land payment and legal registration happen
            independently.
          </p>
        </details>
        <details>
          <summary>Is ownership verified?</summary>
          <p>
            No. Ownership is self-declared by the seller. Buyers must independently verify all
            property documents.
          </p>
        </details>
      </div>
    </main>
  );
}
export function HowPage() {
  const buyer = [
    "Select your preferred location",
    "Browse available land",
    "Open property details",
    "Send an interest request",
    "Communicate anonymously",
    "Negotiate and mutually confirm the price",
    ...(commissionCheckoutPaused
      ? ["Keep in touch through Propown chat"]
      : ["Pay 0.05% commission", "Unlock contacts after both parties pay"]),
    "Inspect, verify and purchase independently",
  ];
  const seller = [
    "Register and complete your profile",
    "Create your property listing",
    "Upload your own photographs",
    "Mark an approximate land boundary",
    "Receive buyer interest requests",
    "Negotiate the land price",
    "Explicitly confirm the deal",
    ...(commissionCheckoutPaused
      ? ["Keep in touch through Propown chat"]
      : ["Pay 0.05% commission", "Connect directly and arrange inspection"]),
    "Update availability after the transaction",
  ];
  return (
    <main className="page-main container">
      <div className="page-heading">
        <div>
          <h1>How Propown works</h1>
        </div>
      </div>
      <div className="journey-grid">
        {[
          { title: "Buying land", steps: buyer, to: "/buy" },
          { title: "Selling land", steps: seller, to: "/sell" },
        ].map((j) => (
          <section key={j.title}>
            <h2>{j.title}</h2>
            {j.steps.map((step, i) => (
              <div className="journey-item" key={step}>
                <span className="step-number">{i + 1}</span>
                <p>{step}</p>
              </div>
            ))}
            {
              <Button className="mt-6" asChild>
                <Link to={j.to as "/buy" | "/sell"}>
                  {j.title === "Buying land" ? "Buy Land" : "Sell Land"}
                  <ArrowRight />
                </Link>
              </Button>
            }
          </section>
        ))}
      </div>
      <div className="mt-8">
        <SafetyNotice />
      </div>
    </main>
  );
}
export function HelpPage() {
  const s = useMarketplace();
  const [reason, setReason] = useState("");
  const [type, setType] = useState("Listing assistance");
  return (
    <main className="page-main container">
      <div className="page-heading">
        <div>
          <h1>Help &amp; support</h1>
        </div>
      </div>
      <div className="calculator-layout">
        <div className="prose">
          <h2>Common questions</h2>
          {[
            [
              "Is legal ownership verified?",
              "No. Independently inspect the land and verify ownership documents.",
            ],
            [
              "When do contacts unlock?",
              commissionCheckoutPaused
                ? "Use Propown chat to stay in touch. Contact details already unlocked remain available in My Deals."
                : "After both parties confirm the same deal and both commission payments are verified.",
            ],
            [
              "What if only I request a refund?",
              "After contact unlocking, your request remains pending until the other party raises an independent ticket.",
            ],
            [
              "Can I report an unavailable property?",
              "Yes. Use the report option on the listing or include the listing reference in your email to support.",
            ],
          ].map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
          <p>Policies are provisional and require legal review before launch.</p>
        </div>
        <aside className="space-y-5" aria-label="Contact support">
          <section className="panel space-y-3">
            <h2>Contact Propown support</h2>
            <p className="subtitle">
              For help with an existing listing or deal, include its reference in your email.
            </p>
            <Button asChild>
              <a href={supportEmailHref} className="max-w-full whitespace-normal break-all">
                <Mail size={16} aria-hidden="true" /> {supportEmail}
              </a>
            </Button>
          </section>
          {isDemoMode && (
            <form
              className="panel"
              onSubmit={(e) => {
                e.preventDefault();
                if (!s.session) {
                  return;
                }
                const submitted = act(
                  () => supportService.submit(`${type}: ${reason}`),
                  "Demonstration support ticket submitted",
                );
                if (submitted) setReason("");
              }}
            >
              <h3>Submit a support ticket</h3>
              <label htmlFor="support-type">Issue</label>
              <select id="support-type" value={type} onChange={(e) => setType(e.target.value)}>
                {[
                  "Listing assistance",
                  "Payment assistance",
                  "Refund assistance",
                  "Fraudulent listing",
                  "Unavailable property",
                  "Contact-sharing violation",
                  "Dispute",
                ].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <label htmlFor="support-reason" className="mt-5">
                Details and property/deal reference
              </label>
              <textarea
                id="support-reason"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              {s.session ? (
                <Button type="submit" className="mt-5">
                  Submit Demo Ticket
                </Button>
              ) : (
                <Button asChild className="mt-5">
                  <Link to="/login" search={{ redirect: "/help" }}>
                    Login to submit
                  </Link>
                </Button>
              )}
              <p className="text-xs text-muted-foreground mt-4">
                Demo tickets are stored in this browser only; they are not sent to a support team.
              </p>
            </form>
          )}
        </aside>
      </div>
    </main>
  );
}
export function PolicyPage({ kind }: { kind: "privacy" | "terms" | "about" | "safety" }) {
  const title = {
    privacy: "Privacy policy",
    terms: "Terms & conditions",
    about: "About Propown",
    safety: "Safety guidelines",
  }[kind];
  return (
    <main className="page-main container">
      <div className="prose">
        <div className="eyebrow">Propown</div>
        <h1>{title}.</h1>
        <p className="notice">Provisional content — requires legal review before public launch.</p>
        <h2>
          {kind === "about"
            ? "Direct connections, without traditional brokers."
            : "Your connection. Your responsibility."}
        </h2>
        <p>
          Propown facilitates land discovery, anonymous negotiation and direct connections between
          buyers and sellers in India. It does not verify legal ownership, collect land purchase
          payments or execute property registration.
        </p>
        <h2>Privacy and contact information</h2>
        <p>
          Public listings use approximate locations and anonymous seller IDs. Contacts are disclosed
          only to authorized deal participants after both payments are verified.
        </p>
        {kind === "privacy" && !isDemoMode && (
          <p>
            Propown stores saved listings and up to 30 recently viewed listings on your account. You
            can remove saved listings or clear your viewing history from your account menu.
          </p>
        )}
        {isDemoMode ? (
          <p>
            Demonstration account and marketplace data is stored in your browser. Use fictional
            information.
          </p>
        ) : (
          <p>
            For manual UPI payments, Propown stores your submitted bank reference, commission
            amount, and verification status. Administrators use this information to reconcile
            payments and refunds.
          </p>
        )}
        <h2>Verification and safety</h2>
        <p>
          Never send Aadhaar or government documents, payment credentials or contact details through
          anonymous chat. Visit the property independently, verify the ownership chain and consult a
          qualified legal professional before purchase.
        </p>
        <h2>Fees and refunds</h2>
        <p>
          {commissionCheckoutPaused
            ? "Commission collection is paused. The refund policy still applies to any commission already paid."
            : "Each party pays 0.05% of the agreed value. One-party payment cancellation before unlocking receives a full refund. After both payments and unlocking, mutual tickets are required and 10% of commission is deducted."}
        </p>
        <Button variant="outline" asChild>
          <Link to="/help">
            Help & Support <ArrowRight />
          </Link>
        </Button>
      </div>
    </main>
  );
}
