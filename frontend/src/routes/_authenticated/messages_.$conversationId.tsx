import { createFileRoute } from "@tanstack/react-router";
import { MessagesPage } from "@/features/messages";
import { LiveMessagesPage } from "@/features/live-chat";
import { pageHead } from "@/lib/metadata";
import { isDemoMode } from "@/services/mode";
export const Route = createFileRoute("/_authenticated/messages_/$conversationId")({
  head: () =>
    pageHead(
      "Private Conversation",
      "View your private connection with a buyer or seller on Propown.",
    ),
  component: Page,
});
function Page() {
  const { conversationId } = Route.useParams();
  return (
    <main className="page-main container">
      {isDemoMode ? <MessagesPage id={conversationId} /> : <LiveMessagesPage id={conversationId} />}
    </main>
  );
}
