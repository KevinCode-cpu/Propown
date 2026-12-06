import { createFileRoute } from "@tanstack/react-router";
import { HelpPage } from "@/features/info";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/help")({
  head: () =>
    pageHead(
      "Help and Support",
      "Get help with land listings, commission payments, refunds and safety.",
    ),
  component: HelpPage,
});
