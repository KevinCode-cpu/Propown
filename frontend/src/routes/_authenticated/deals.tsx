import { createFileRoute } from "@tanstack/react-router";
import { DealsPage } from "@/features/deals";
import { LiveDealsPage } from "@/features/live-deals";
import { pageHead } from "@/lib/metadata";
import { isDemoMode } from "@/services/mode";
export const Route = createFileRoute("/_authenticated/deals")({
  head: () => pageHead("My Deals", "Review the land deals you have confirmed on Propown."),
  component: Page,
});
function Page() {
  return (
    <main className="page-main container">{isDemoMode ? <DealsPage /> : <LiveDealsPage />}</main>
  );
}
