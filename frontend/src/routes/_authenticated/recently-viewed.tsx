import { createFileRoute } from "@tanstack/react-router";
import { BuyerActivityPage } from "@/features/account";
import { pageHead } from "@/lib/metadata";

export const Route = createFileRoute("/_authenticated/recently-viewed")({
  head: () =>
    pageHead("Recently Viewed", "Return to land listings you recently viewed on Propown."),
  component: RecentlyViewedPage,
});

function RecentlyViewedPage() {
  return (
    <main className="page-main container">
      <BuyerActivityPage view="recent" />
    </main>
  );
}
