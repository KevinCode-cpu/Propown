import { createFileRoute } from "@tanstack/react-router";
import { DealPage } from "@/features/deals";
import { LiveDealContact } from "@/features/live-payments";
import { pageHead } from "@/lib/metadata";
import { isDemoMode } from "@/services/mode";
export const Route = createFileRoute("/_authenticated/deals_/$dealId_/contact")({
  head: () =>
    pageHead(
      "Deal Contact Details",
      "Access authorized contact and property details for a confirmed Propown deal.",
    ),
  component: Page,
});
function Page() {
  const { dealId } = Route.useParams();
  return (
    <main className="page-main container">
      {isDemoMode ? <DealPage id={dealId} mode="contact" /> : <LiveDealContact id={dealId} />}
    </main>
  );
}
