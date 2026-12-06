import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@/features/info";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/safety")({
  head: () =>
    pageHead(
      "Safety",
      "Provisional Propown safety information. Land ownership verification remains independent.",
    ),
  component: Page,
});
function Page() {
  return <PolicyPage kind="safety" />;
}
