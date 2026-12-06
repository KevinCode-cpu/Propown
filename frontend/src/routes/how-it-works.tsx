import { createFileRoute } from "@tanstack/react-router";
import { HowPage } from "@/features/info";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/how-it-works")({
  head: () =>
    pageHead(
      "How It Works",
      "Follow the buyer and seller journeys from land discovery to direct connection.",
    ),
  component: HowPage,
});
