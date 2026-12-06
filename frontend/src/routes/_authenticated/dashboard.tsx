import { createFileRoute } from "@tanstack/react-router";
import { DashboardPage } from "@/features/account";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () =>
    pageHead(
      "My Dashboard",
      "Manage your Propown my dashboard in the connected marketplace demonstration.",
    ),
  component: Page,
});
function Page() {
  return (
    <main className="page-main container">
      <DashboardPage />
    </main>
  );
}
