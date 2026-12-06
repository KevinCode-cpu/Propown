import { createFileRoute } from "@tanstack/react-router";
import { RequestsPage } from "@/features/account";
import { LiveRequestsPage } from "@/features/interest";
import { pageHead } from "@/lib/metadata";
import { isDemoMode } from "@/services/mode";
import type { InterestDirection } from "@/services/interest";
export const Route = createFileRoute("/_authenticated/requests")({
  validateSearch: (raw: Record<string, unknown>): { tab?: InterestDirection } => {
    const tab = raw["tab"];
    return tab === "sent" || tab === "received" ? { tab } : {};
  },
  head: () =>
    pageHead("Interest Requests", "Manage the interest requests you send and receive on Propown."),
  component: Page,
});
function Page() {
  const { tab } = Route.useSearch();
  return (
    <main className="page-main container">
      {isDemoMode ? <RequestsPage /> : <LiveRequestsPage tab={tab ?? "sent"} />}
    </main>
  );
}
