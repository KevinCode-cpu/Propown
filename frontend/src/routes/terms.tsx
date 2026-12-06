import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@/features/info";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/terms")({
  head: () =>
    pageHead(
      "Terms",
      "Provisional Propown terms information. Land ownership verification remains independent.",
    ),
  component: Page,
});
function Page() {
  return <PolicyPage kind="terms" />;
}
