import { createFileRoute } from "@tanstack/react-router";
import { DealPage } from "@/features/deals";
import { LiveRefundPage } from "@/features/live-refunds";
import { isDemoMode } from "@/services/mode";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/_authenticated/deals_/$dealId_/refund")({
  head: () =>
    pageHead(
      "Cancellation and Refund",
      "Review your cancellation options, refund tickets and commission refund status.",
    ),
  component: Page,
});
function Page() {
  const { dealId } = Route.useParams();
  return (
    <main className="page-main container">
      {isDemoMode ? (
        <DealPage id={dealId} mode="refund" />
      ) : (
        <LiveRefundPage key={dealId} id={dealId} />
      )}
    </main>
  );
}
