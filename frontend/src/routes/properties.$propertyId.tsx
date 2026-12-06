import { createFileRoute } from "@tanstack/react-router";
import { PropertyDetails } from "@/features/discovery";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/properties/$propertyId")({
  head: ({ params }) =>
    pageHead(
      `Land Listing ${params.propertyId}`,
      "Explore asking prices, approximate location and anonymous seller information. Verify land ownership independently.",
    ),
  component: Page,
});
function Page() {
  return <PropertyDetails id={Route.useParams().propertyId} />;
}
