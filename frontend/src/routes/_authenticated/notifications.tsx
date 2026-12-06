import { createFileRoute } from "@tanstack/react-router";
import { NotificationsPage } from "@/features/account";
import { LiveNotificationsPage } from "@/features/interest";
import { pageHead } from "@/lib/metadata";
import { isDemoMode } from "@/services/mode";
export const Route = createFileRoute("/_authenticated/notifications")({
  head: () =>
    pageHead("Notifications", "View updates about your Propown interest requests and listings."),
  component: Page,
});
function Page() {
  return (
    <main className="page-main container">
      {isDemoMode ? <NotificationsPage /> : <LiveNotificationsPage />}
    </main>
  );
}
