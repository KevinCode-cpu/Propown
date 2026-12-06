import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { LockKeyhole, Send } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Empty } from "@/components/marketplace/shared";
import { AccountLayout } from "@/components/marketplace/shell";
import { Button } from "@/components/ui/button";
import { apiError, usePhoneUser } from "@/services/accounts";
import {
  markChatRead,
  refreshChat,
  sendChatMessage,
  useChatHistory,
  useChatInbox,
  useChatUpdates,
} from "@/services/chat";
import { useInterestConversation } from "@/services/interest";
import { ReportCase } from "./report-case";
import { LiveNegotiation } from "./live-negotiation";

const messageTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export function LiveMessagesPage({ id }: { id?: string }) {
  const user = usePhoneUser();
  const inbox = useChatInbox(user);
  const items = [
    ...new Map(
      inbox.data?.pages.flatMap((page) => page.items.map((item) => [item.id, item] as const)),
    ).values(),
  ];
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <h1>Messages.</h1>
          <p className="subtitle">Private conversations about your land listings and requests.</p>
        </div>
      </div>
      <div className="chat-layout">
        <aside className="chat-list live-chat-list">
          <h2 className="mb-3 text-sm font-semibold">Conversations</h2>
          {inbox.isPending && (
            <p className="subtitle text-xs" role="status">
              Loading conversations…
            </p>
          )}
          {!inbox.data && inbox.isError && (
            <>
              <p className="form-error" role="alert">
                {apiError(inbox.error, "Conversations could not be loaded.")}
              </p>
              <Button variant="outline" size="sm" onClick={() => void inbox.refetch()}>
                Try again
              </Button>
            </>
          )}
          {inbox.isSuccess && items.length === 0 && (
            <p className="subtitle text-xs">No conversations yet.</p>
          )}
          {items.map((item) => (
            <Link key={item.id} to="/messages/$conversationId" params={{ conversationId: item.id }}>
              <span className="flex items-center justify-between gap-2">
                {item.counterpart}
                {item.unread > 0 && (
                  <span className="badge gold" aria-label={`${item.unread} unread messages`}>
                    {item.unread}
                  </span>
                )}
              </span>
              <small>{item.property_title}</small>
            </Link>
          ))}
          {inbox.hasNextPage && (
            <Button
              variant="outline"
              size="sm"
              disabled={inbox.isFetchingNextPage}
              onClick={() => void inbox.fetchNextPage()}
            >
              {inbox.isFetchNextPageError
                ? "Retry loading conversations"
                : "Load More Conversations"}
            </Button>
          )}
        </aside>
        {id && user ? (
          <ConversationView key={`${user.uid}:${id}`} user={user} id={id} />
        ) : id ? (
          <p role="status">Loading conversation…</p>
        ) : (
          <Empty
            title={
              items.length ? "Choose a conversation" : "An accepted request opens a conversation"
            }
            description={
              items.length
                ? "Select a buyer or seller to view your messages."
                : "Go to Interest Requests to see your connections."
            }
          >
            {items.length === 0 && (
              <Button asChild>
                <Link to="/requests">View Requests</Link>
              </Button>
            )}
          </Empty>
        )}
      </div>
    </AccountLayout>
  );
}

function ConversationView({ user, id }: { user: User; id: string }) {
  const conversation = useInterestConversation(user, id);
  if (!conversation.data) {
    return conversation.isError ? (
      <Empty
        title="Conversation unavailable"
        description={apiError(conversation.error, "Try again in a moment.")}
      >
        <Button variant="outline" asChild>
          <Link to="/messages">Back to Messages</Link>
        </Button>
      </Empty>
    ) : (
      <p role="status">Loading conversation…</p>
    );
  }
  return (
    <ChatThread
      id={id}
      user={user}
      counterpart={conversation.data.counterpart}
      title={conversation.data.property_title}
      propertyId={conversation.data.property_available ? conversation.data.property_id : undefined}
    />
  );
}

function ChatThread({
  user,
  id,
  counterpart,
  title,
  propertyId,
}: {
  user: User;
  id: string;
  counterpart: "Buyer" | "Seller";
  title: string;
  propertyId: string | undefined;
}) {
  const queryClient = useQueryClient();
  const live = useChatUpdates(user, id);
  const history = useChatHistory(user, id, live);
  const [draft, setDraft] = useState("");
  const [report, setReport] = useState<{ messageId?: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [atEnd, setAtEnd] = useState(true);
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const viewport = useRef<HTMLDivElement>(null);
  const oldHeight = useRef<number | null>(null);
  const lastReceipt = useRef(0);
  const submission = useRef<{ text: string; key: string } | null>(null);

  const current = history.data?.pages[0];
  const newestId = current?.items.at(-1)?.id ?? 0;
  const messageCount =
    history.data?.pages.reduce((count, page) => count + page.items.length, 0) ?? 0;
  const messages =
    history.data?.pages
      .slice()
      .reverse()
      .flatMap((page) => page.items) ?? [];
  const readThrough = current?.read_through ?? 0;

  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState === "visible") lastReceipt.current = 0;
      setVisible(document.visibilityState === "visible");
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useLayoutEffect(() => {
    const content = viewport.current;
    if (!content) return;
    if (oldHeight.current !== null) {
      content.scrollTop += content.scrollHeight - oldHeight.current;
      oldHeight.current = null;
    } else if (atEnd) {
      content.scrollTop = content.scrollHeight;
    }
  }, [atEnd, messageCount, newestId]);

  useEffect(() => {
    if (!visible || !atEnd || newestId <= Math.max(readThrough, lastReceipt.current)) return;
    lastReceipt.current = newestId;
    void markChatRead(user, id, newestId)
      .then(() => refreshChat(queryClient, user))
      .catch(() => {
        // Leave the message unread on failure. The next opened thread can retry.
      });
  }, [atEnd, visible, newestId, readThrough, user, id, queryClient]);

  async function send() {
    const text = draft.trim();
    if (sending || !text) return;
    setSending(true);
    setError("");
    if (submission.current?.text !== text) submission.current = { text, key: crypto.randomUUID() };
    try {
      await sendChatMessage(user, id, submission.current.key, text);
      submission.current = null;
      setDraft("");
      setAtEnd(true);
      await refreshChat(queryClient, user);
    } catch (failure) {
      setError(apiError(failure, "The message could not be sent. Try again."));
    } finally {
      setSending(false);
    }
  }

  async function loadOlder() {
    oldHeight.current = viewport.current?.scrollHeight ?? null;
    const result = await history.fetchNextPage();
    if (result.isFetchNextPageError) oldHeight.current = null;
  }

  return (
    <div className="chat-main">
      <div className="chat-header">
        <div>
          <h2 className="font-semibold">{counterpart}</h2>
          {propertyId ? (
            <Link
              className="text-xs text-primary"
              to="/properties/$propertyId"
              params={{ propertyId }}
            >
              {title}
            </Link>
          ) : (
            <p className="text-xs text-muted-foreground">{title}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <span className="badge">
            <LockKeyhole size={12} /> Anonymous conversation
          </span>
          <Button variant="ghost" size="sm" onClick={() => setReport({})}>
            Report user
          </Button>
        </div>
      </div>
      <div
        className="chat-messages"
        ref={viewport}
        role="log"
        aria-label="Conversation messages"
        onScroll={(event) => {
          const content = event.currentTarget;
          setAtEnd(content.scrollHeight - content.clientHeight - content.scrollTop < 32);
        }}
      >
        {history.hasNextPage && (
          <Button
            variant="link"
            size="sm"
            disabled={history.isFetchingNextPage}
            onClick={() => void loadOlder()}
          >
            {history.isFetchNextPageError ? "Retry loading messages" : "Load Older Messages"}
          </Button>
        )}
        {history.isPending && <p role="status">Loading messages…</p>}
        {!history.data && history.isError && (
          <Empty
            title="Messages could not be loaded"
            description={apiError(history.error, "Try again in a moment.")}
          >
            <Button variant="outline" size="sm" onClick={() => void history.refetch()}>
              Try again
            </Button>
          </Empty>
        )}
        {history.isSuccess && messages.length === 0 && (
          <p className="text-xs text-muted-foreground text-center my-5">
            Start a conversation about the property.
          </p>
        )}
        {messages.map((message) => (
          <div className={`chat-bubble break-words ${message.mine ? "mine" : ""}`} key={message.id}>
            <p className="whitespace-pre-wrap">{message.text}</p>
            <small>
              {messageTime.format(new Date(message.sent_at))}
              {message.mine &&
                (message.id <= (current?.peer_read_through ?? 0) ? " · Read" : " · Sent")}
            </small>
            {!message.mine && !message.moderated && (
              <Button size="sm" variant="link" onClick={() => setReport({ messageId: message.id })}>
                Report message
              </Button>
            )}
          </div>
        ))}
      </div>
      {report && (
        <ReportCase
          target={{ type: "conversation", id, messageId: report.messageId }}
          onClose={() => setReport(null)}
        />
      )}
      <LiveNegotiation user={user} id={id} live={live} counterpart={counterpart} />
      <p className="px-4 pt-3 text-xs text-muted-foreground" role="status">
        {live ? "Live updates connected" : "Connecting to live updates…"}
      </p>
      {error && (
        <p className="px-4 pt-3 form-error" role="alert">
          {error}
        </p>
      )}
      {current?.closed ? (
        <p className="px-4 py-3 subtitle">This conversation closed when the deal was cancelled.</p>
      ) : (
        <form
          className="chat-compose"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <input
            aria-label="Message"
            placeholder="Write a message about the property"
            value={draft}
            maxLength={2000}
            disabled={sending || !history.data}
            onChange={(event) => {
              setDraft(event.target.value);
              setError("");
            }}
          />
          <Button type="submit" disabled={sending || !draft.trim() || !history.data}>
            <Send /> Send
          </Button>
        </form>
      )}
    </div>
  );
}
