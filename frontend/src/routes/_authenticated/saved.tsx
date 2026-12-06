import { createFileRoute } from "@tanstack/react-router";
import { BuyerActivityPage } from "@/features/account";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/_authenticated/saved")({
  head: () =>
    pageHead("Saved Properties", "Find and manage the land listings you saved on Propown."),
  component: Page,
});
function Page() {
  return (
    <main className="page-main container">
      <BuyerActivityPage view="saved" />
    </main>
  );
}
