import { createFileRoute } from "@tanstack/react-router";
import { BuyPage } from "@/features/discovery";
import { parseBuySearch } from "@/services/catalog-filters";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/buy")({
  validateSearch: parseBuySearch,
  head: () =>
    pageHead(
      "Explore Land",
      "Search residential, agricultural and commercial land across all Indian states and union territories.",
    ),
  component: Page,
});
function Page() {
  return <BuyPage search={Route.useSearch()} />;
}
