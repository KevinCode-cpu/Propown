import { createFileRoute } from "@tanstack/react-router";
import { PaymentsPage } from "@/features/account";
import { LiveDealsPage } from "@/features/live-deals";
import { isDemoMode } from "@/services/mode";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/_authenticated/payments")({
  head: () =>
    pageHead("Payments and Refunds", "Manage your Propown commission payments and refunds."),
  component: Page,
});
function Page() {
  return (
    <main className="page-main container">
      {isDemoMode ? <PaymentsPage /> : <LiveDealsPage payments />}
    </main>
  );
}
