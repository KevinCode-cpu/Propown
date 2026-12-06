import { createFileRoute } from "@tanstack/react-router";
import { CommissionPage } from "@/features/info";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/commission")({
  head: () =>
    pageHead(
      "Fair Commission",
      "Calculate the 0.05% fee and understand cancellation and refund rules.",
    ),
  component: CommissionPage,
});
