import { createFileRoute } from "@tanstack/react-router";
import { SavedPage } from "@/features/account";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/_authenticated/saved")({
  head: () =>
    pageHead(
      "Saved Properties",
      "Manage your Propown saved properties in the connected marketplace demonstration.",
    ),
  component: Page,
});
function Page() {
  return (
    <main className="page-main container">
      <SavedPage />
    </main>
  );
}
