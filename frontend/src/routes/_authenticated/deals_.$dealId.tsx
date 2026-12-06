import { createFileRoute } from "@tanstack/react-router";
import { DealPage } from "@/features/deals";
import { LiveDealPage } from "@/features/live-deals";
import { pageHead } from "@/lib/metadata";
import { isDemoMode } from "@/services/mode";
export const Route = createFileRoute("/_authenticated/deals_/$dealId")({
  head: () =>
    pageHead("Deal Details", "Review the confirmed terms and commission on your Propown deal."),
  component: Page,
});
function Page() {
  const { dealId } = Route.useParams();
  return (
    <main className="page-main container">
      {isDemoMode ? <DealPage id={dealId} /> : <LiveDealPage id={dealId} />}
    </main>
  );
}
