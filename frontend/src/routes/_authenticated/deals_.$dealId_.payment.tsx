import { createFileRoute } from "@tanstack/react-router";
import { DealPage } from "@/features/deals";
import { LiveDealPage } from "@/features/live-deals";
import { pageHead } from "@/lib/metadata";
import { commissionCheckoutPaused, isDemoMode } from "@/services/mode";
export const Route = createFileRoute("/_authenticated/deals_/$dealId_/payment")({
  head: () =>
    pageHead(
      commissionCheckoutPaused ? "Commission History" : "Commission Payment",
      commissionCheckoutPaused
        ? "Review past commission payments for your confirmed Propown deal."
        : "Review and pay the platform commission for your confirmed Propown deal.",
    ),
  component: Page,
});
function Page() {
  const { dealId } = Route.useParams();
  return (
    <main className="page-main container">
      {isDemoMode ? <DealPage id={dealId} mode="payment" /> : <LiveDealPage id={dealId} />}
    </main>
  );
}
