import { createFileRoute } from "@tanstack/react-router";
import { MessagesPage } from "@/features/messages";
import { LiveMessagesPage } from "@/features/live-chat";
import { pageHead } from "@/lib/metadata";
import { isDemoMode } from "@/services/mode";
export const Route = createFileRoute("/_authenticated/messages")({
  head: () =>
    pageHead("Anonymous Messages", "Read and reply to your private anonymous messages on Propown."),
  component: Page,
});
function Page() {
  return (
    <main className="page-main container">
      {isDemoMode ? <MessagesPage /> : <LiveMessagesPage />}
    </main>
  );
}
