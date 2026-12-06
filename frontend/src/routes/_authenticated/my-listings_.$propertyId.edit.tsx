import { createFileRoute } from "@tanstack/react-router";
import { SellPage } from "@/features/seller";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/_authenticated/my-listings_/$propertyId/edit")({
  head: () =>
    pageHead(
      "Edit Land Listing",
      "Edit Land Listing for authorized Propown participants. Demonstration services only.",
    ),
  component: Page,
});
function Page() {
  return <SellPage editId={Route.useParams().propertyId} />;
}
