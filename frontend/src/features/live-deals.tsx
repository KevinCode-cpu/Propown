import { Link } from "@tanstack/react-router";
import { AccountLayout } from "@/components/marketplace/shell";
import { Empty } from "@/components/marketplace/shared";
import { Button } from "@/components/ui/button";
import { apiError, usePhoneUser } from "@/services/accounts";
import { commissionCheckoutPaused } from "@/services/mode";
import {
  dealCurrency,
  displayArea,
  useConfirmedDeal,
  useConfirmedDeals,
} from "@/services/negotiation";
import { AgreedTerms } from "./live-negotiation";
import { LiveDealPayments } from "./live-payments";

const resolutionLabels = {
  CANCELLED: "Cancelled",
  AWAITING_OTHER_PARTY: "Refund requested",
  REVIEW: "Under review",
};
const confirmedTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export function LiveDealsPage({ payments = false }: { payments?: boolean }) {
  const user = usePhoneUser();
  const deals = useConfirmedDeals(user);
  const items = [
    ...new Map(
      deals.data?.pages.flatMap((page) => page.items.map((deal) => [deal.id, deal] as const)),
    ).values(),
  ];
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <h1>{payments ? "Payments and refunds." : "My deals."}</h1>
          <p className="subtitle">
            {payments
              ? "Review commissions and track refund requests for each deal."
              : "Preliminary agreements confirmed by both participants."}
          </p>
        </div>
      </div>
      {deals.isPending && <p role="status">Loading deals…</p>}
      {!deals.data && deals.isError && (
        <Empty
          title="Deals could not be loaded"
          description={apiError(deals.error, "Try again in a moment.")}
        >
          <Button variant="outline" onClick={() => void deals.refetch()}>
            Try Again
          </Button>
        </Empty>
      )}
      {deals.isSuccess && items.length === 0 && (
        <Empty
          title="No confirmed deals yet"
          description="Open a conversation to make or review an offer."
        >
          <Button asChild>
            <Link to="/messages">Open Messages</Link>
          </Button>
        </Empty>
      )}
      <div className="stack">
        {items.map((deal) => (
          <article className="panel space-y-3" key={deal.id}>
            <h2 className="font-semibold">{deal.property_title}</h2>
            {deal.resolution && <p className="badge">{resolutionLabels[deal.resolution]}</p>}
            {payments && !commissionCheckoutPaused ? (
              <p>Your commission · {dealCurrency(deal.commission_per_party)}</p>
            ) : (
              <AgreedTerms terms={deal} />
            )}
            {payments ? (
              <Button variant="outline" asChild>
                <Link to="/deals/$dealId/refund" params={{ dealId: deal.id }}>
                  Cancellation and refunds
                </Link>
              </Button>
            ) : (
              <Button variant="outline" asChild>
                <Link to="/deals/$dealId" params={{ dealId: deal.id }}>
                  View Deal
                </Link>
              </Button>
            )}
            {!commissionCheckoutPaused && (
              <Button asChild>
                <Link to="/deals/$dealId/payment" params={{ dealId: deal.id }}>
                  Commission payment
                </Link>
              </Button>
            )}
          </article>
        ))}
        {deals.hasNextPage && (
          <Button
            variant="outline"
            disabled={deals.isFetchingNextPage}
            onClick={() => void deals.fetchNextPage()}
          >
            {deals.isFetchNextPageError ? "Retry Older Deals" : "Load Older Deals"}
          </Button>
        )}
      </div>
    </AccountLayout>
  );
}

export function LiveDealPage({ id }: { id: string }) {
  const user = usePhoneUser();
  const result = useConfirmedDeal(user, id);
  const deal = result.data;
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <h1>Deal details.</h1>
          {deal && (
            <p className="subtitle">
              Confirmed {confirmedTime.format(new Date(deal.confirmed_at))}
            </p>
          )}
        </div>
        <Button variant="outline" asChild>
          <Link to="/deals">My Deals</Link>
        </Button>
      </div>
      {!deal && result.isPending && <p role="status">Loading deal…</p>}
      {!deal && result.isError && (
        <Empty
          title="Deal unavailable"
          description={apiError(result.error, "Try again in a moment.")}
        >
          <Button variant="outline" onClick={() => void result.refetch()}>
            Try Again
          </Button>
        </Empty>
      )}
      {deal && (
        <section className="panel space-y-4">
          <h2 className="font-semibold">{deal.property_title}</h2>
          <AgreedTerms terms={deal} />
          <p className="subtitle">
            {deal.square_metres_per_unit === null
              ? `${deal.unit} as listed in ${deal.district}, ${deal.state}. No square metre conversion was applied.`
              : `1 ${deal.unit} = ${displayArea(deal.square_metres_per_unit)} m²`}
          </p>
          {!commissionCheckoutPaused && (
            <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              <div>
                <dt>Buyer commission</dt>
                <dd>{dealCurrency(deal.commission_per_party)}</dd>
              </div>
              <div>
                <dt>Seller commission</dt>
                <dd>{dealCurrency(deal.commission_per_party)}</dd>
              </div>
              <div>
                <dt>Combined commission</dt>
                <dd>{dealCurrency(deal.combined_commission)}</dd>
              </div>
            </dl>
          )}
          {user && (
            <LiveDealPayments
              key={`${user.uid}:${deal.id}`}
              user={user}
              id={deal.id}
              commission={dealCurrency(deal.commission_per_party)}
            />
          )}
          <Button variant="outline" asChild>
            <Link to="/deals/$dealId/refund" params={{ dealId: deal.id }}>
              Cancellation and refunds
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to="/messages/$conversationId" params={{ conversationId: deal.conversation_id }}>
              Open Conversation
            </Link>
          </Button>
        </section>
      )}
    </AccountLayout>
  );
}
