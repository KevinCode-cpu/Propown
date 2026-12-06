import { createFileRoute } from "@tanstack/react-router";
import { ListingsPage } from "@/features/account";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/_authenticated/my-listings")({
  head: () =>
    pageHead(
      "My Listings",
      "Manage your Propown my listings in the connected marketplace demonstration.",
    ),
  component: Page,
});
function Page() {
  return (
    <main className="page-main container">
      <ListingsPage />
    </main>
  );
}
