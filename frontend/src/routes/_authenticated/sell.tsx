import { createFileRoute } from "@tanstack/react-router";
import { SellPage } from "@/features/seller";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/_authenticated/sell")({
  head: () =>
    pageHead(
      "List Your Land",
      "Create a land listing with area, pricing, approximate boundaries and seller declarations.",
    ),
  component: SellPage,
});
