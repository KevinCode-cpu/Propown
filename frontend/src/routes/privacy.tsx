import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@/features/info";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/privacy")({
  head: () =>
    pageHead(
      "Privacy",
      "Provisional Propown privacy information. Land ownership verification remains independent.",
    ),
  component: Page,
});
function Page() {
  return <PolicyPage kind="privacy" />;
}
