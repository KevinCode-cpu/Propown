import { createFileRoute } from "@tanstack/react-router";
import { CommissionPage } from "@/features/info";
import { pageHead } from "@/lib/metadata";
import { commissionCheckoutPaused } from "@/services/mode";
export const Route = createFileRoute("/commission")({
  head: () =>
    pageHead(
      "Commission and Refunds",
      commissionCheckoutPaused
        ? "Get help with a previous Propown payment while commission collection is paused."
        : "Calculate the 0.05% fee and understand cancellation and refund rules.",
    ),
  component: CommissionPage,
});
