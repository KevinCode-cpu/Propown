import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { useRef, useState } from "react";
import { Dialog } from "@/components/marketplace/shared";
import { Button } from "@/components/ui/button";
import { apiError } from "@/services/accounts";
import { refreshChat } from "@/services/chat";
import {
  dealCurrency,
  displayArea,
  respondToOffer,
  sendOffer,
  useNegotiation,
  type AgreementTerms,
  type ListingTerms,
  type NegotiatedOffer,
  type OfferAction,
} from "@/services/negotiation";
import { units } from "@/services/rules";
import type { Unit } from "@/services/types";

export function AgreedTerms({ terms }: { terms: AgreementTerms }) {
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      <div>
        <dt className="text-muted-foreground">Area</dt>
        <dd>
          {displayArea(terms.area)} {terms.unit}
        </dd>
      </div>
      <div>
        <dt className="text-muted-foreground">Price per {terms.unit}</dt>
        <dd>{dealCurrency(terms.price_per_unit)}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">Total land value</dt>
        <dd className="font-semibold">{dealCurrency(terms.total_value)}</dd>
      </div>
    </dl>
  );
}

function OfferForm({
  listing,
  counter,
  onClose,
  user,
  id,
}: {
  listing: ListingTerms;
  counter: NegotiatedOffer | null;
  onClose: () => void;
  user: User;
  id: string;
}) {
  const initial = counter ?? listing;
  const [area, setArea] = useState(displayArea(initial.area));
  const [unit, setUnit] = useState<Unit>(initial.unit);
  const [price, setPrice] = useState(displayArea(initial.price_per_unit));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef<{ identity: string; key: string } | undefined>(undefined);
  const queryClient = useQueryClient();

  async function submit() {
    if (pending) return;
    setPending(true);
    setError("");
    const identity = JSON.stringify([area, unit, price]);
    if (attempt.current?.identity !== identity) {
      attempt.current = { identity, key: crypto.randomUUID() };
    }
    try {
      await sendOffer(user, id, {
        area,
        unit,
        price_per_unit: price,
        submission_key: attempt.current.key,
        ...(counter ? { counter_to_id: counter.id } : {}),
      });
      await refreshChat(queryClient, user);
      onClose();
    } catch (failure) {
      setError(apiError(failure, "The offer could not be sent. Please try again."));
      void refreshChat(queryClient, user);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      title={counter ? "Make a counteroffer" : "Make an offer"}
      onClose={() => !pending && onClose()}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="form-field">
          <label htmlFor="negotiation-area">Land area</label>
          <input
            id="negotiation-area"
            inputMode="decimal"
            pattern="[0-9]+([.][0-9]{1,4})?"
            value={area}
            onChange={(e) => setArea(e.target.value)}
            required
            disabled={pending}
          />
        </div>
        <div className="form-field">
          <label htmlFor="negotiation-unit">Measurement unit</label>
          <select
            id="negotiation-unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value as Unit)}
            disabled={pending}
          >
            {units
              .filter(
                (option) =>
                  option === listing.unit ||
                  option === initial.unit ||
                  (option !== "Katha" && option !== "Bigha"),
              )
              .map((option) => (
                <option key={option}>{option}</option>
              ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="negotiation-price">Proposed price per {unit} (₹)</label>
          <input
            id="negotiation-price"
            inputMode="decimal"
            pattern="[0-9]+([.][0-9]{1,2})?"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            required
            disabled={pending}
          />
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : counter ? "Send Counteroffer" : "Send Offer"}
        </Button>
      </form>
    </Dialog>
  );
}

const offerTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export function LiveNegotiation({
  user,
  id,
  live,
  counterpart,
}: {
  user: User;
  id: string;
  live: boolean;
  counterpart: "Seller" | "Buyer";
}) {
  const queryClient = useQueryClient();
  const negotiation = useNegotiation(user, id, live);
  const [form, setForm] = useState<{ counter: NegotiatedOffer | null } | null>(null);
  const [confirmation, setConfirmation] = useState<NegotiatedOffer | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const current = negotiation.data?.pages[0];
  const active = current?.active_offer;
  const mineConfirmed =
    counterpart === "Seller" ? active?.buyer_confirmed_at : active?.seller_confirmed_at;
  const peerConfirmed =
    counterpart === "Seller" ? active?.seller_confirmed_at : active?.buyer_confirmed_at;
  const previous = [
    ...new Map(
      negotiation.data?.pages.flatMap((page) =>
        page.items.map((offer) => [offer.id, offer] as const),
      ),
    ).values(),
  ];

  async function respond(offerId: string, action: OfferAction) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await respondToOffer(user, id, offerId, action);
      await refreshChat(queryClient, user);
      setConfirmation(null);
    } catch (failure) {
      setError(apiError(failure, "The offer could not be updated. Please try again."));
      void refreshChat(queryClient, user);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="mx-4 mt-3 space-y-2" aria-label="Deal negotiation">
      {!current && negotiation.isPending && (
        <p className="subtitle text-xs" role="status">
          Loading offers…
        </p>
      )}
      {!current && negotiation.isError && (
        <div className="actions">
          <p className="form-error" role="alert">
            {apiError(negotiation.error, "Offers could not be loaded.")}
          </p>
          <Button variant="outline" size="sm" onClick={() => void negotiation.refetch()}>
            Retry Offers
          </Button>
        </div>
      )}
      {current?.deal ? (
        <div className="offer-card space-y-2">
          <h3 className="font-semibold">
            {current.deal.resolution === "CANCELLED" ? "Deal cancelled" : "Deal confirmed"}
          </h3>
          <AgreedTerms terms={current.deal} />
          <Button variant="outline" size="sm" asChild>
            <Link to="/deals/$dealId" params={{ dealId: current.deal.id }}>
              View Deal
            </Link>
          </Button>
        </div>
      ) : active ? (
        <div className="offer-card space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">
              {active.mine ? "Your offer" : `Offer from ${counterpart}`}
            </h3>
            <span className="badge">{active.status}</span>
          </div>
          <AgreedTerms terms={active} />
          {active.status === "Accepted" && (
            <p className="subtitle text-xs">
              {mineConfirmed ? "You confirmed" : "Your confirmation is needed"} ·{" "}
              {peerConfirmed
                ? `${counterpart} confirmed`
                : `Waiting for ${counterpart.toLowerCase()}`}
            </p>
          )}
          {current?.available === false && (
            <p className="subtitle text-xs">This listing is unavailable for a new agreement.</p>
          )}
          <div className="actions">
            {current?.available && active.status === "Pending" && !active.mine && (
              <>
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() => void respond(active.id, "accept")}
                >
                  Accept Offer
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setForm({ counter: active })}
                >
                  Counteroffer
                </Button>
              </>
            )}
            {current?.available && active.status === "Accepted" && !mineConfirmed && (
              <Button
                size="sm"
                disabled={pending}
                onClick={() => {
                  setError("");
                  setConfirmation(active);
                }}
              >
                Confirm Deal
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => void respond(active.id, active.mine ? "withdraw" : "reject")}
            >
              {active.mine ? "Withdraw Offer" : "Reject Offer"}
            </Button>
          </div>
        </div>
      ) : current?.available ? (
        <Button size="sm" variant="outline" onClick={() => setForm({ counter: null })}>
          Make Offer
        </Button>
      ) : current ? (
        <p className="subtitle text-xs">This listing is unavailable for a new agreement.</p>
      ) : null}
      {error && !confirmation && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {previous.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-primary">Offer history</summary>
          <ul className="max-h-52 space-y-2 overflow-y-auto py-2">
            {previous.map((offer) => (
              <li className="offer-card space-y-1" key={offer.id}>
                <p className="font-semibold">
                  {offer.status} · {offer.mine ? "You" : counterpart}
                </p>
                <p className="subtitle text-xs">{offerTime.format(new Date(offer.created_at))}</p>
                <AgreedTerms terms={offer} />
              </li>
            ))}
            {negotiation.hasNextPage && (
              <li>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={negotiation.isFetchingNextPage}
                  onClick={() => void negotiation.fetchNextPage()}
                >
                  {negotiation.isFetchNextPageError ? "Retry Older Offers" : "Load Older Offers"}
                </Button>
              </li>
            )}
          </ul>
        </details>
      )}
      {form && current && (
        <OfferForm
          user={user}
          id={id}
          listing={current.listing}
          counter={form.counter}
          onClose={() => setForm(null)}
        />
      )}
      {confirmation && (
        <Dialog title="Confirm these terms" onClose={() => !pending && setConfirmation(null)}>
          <AgreedTerms terms={confirmation} />
          <p className="subtitle my-3">
            Both participants must confirm these terms to record the agreement.
          </p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <Button disabled={pending} onClick={() => void respond(confirmation.id, "confirm")}>
            {pending ? "Confirming…" : "Confirm Terms"}
          </Button>
        </Dialog>
      )}
    </section>
  );
}
