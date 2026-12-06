import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useRef, useState } from "react";
import { AvailabilityActions } from "./availability";
import { toast } from "sonner";
import { Empty } from "@/components/marketplace/shared";
import { AccountLayout } from "@/components/marketplace/shell";
import { Button } from "@/components/ui/button";
import { apiError, useAccount, usePhoneUser } from "@/services/accounts";
import {
  decideInterest,
  listingInterestKey,
  readInterestNotifications,
  refreshInterest,
  sendInterest,
  useInterestInbox,
  useInterestNotifications,
  useListingInterest,
  type InterestDecision,
  type InterestDirection,
  type InterestRequest,
  type InterestNotification,
} from "@/services/interest";

const date = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export function PropertyInterestAction({
  propertyId,
  available,
}: {
  propertyId: string;
  available: boolean;
}) {
  const user = usePhoneUser();
  const profile = useAccount();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listing = useListingInterest(available && profile.data?.complete ? user : null, propertyId);
  const submissionKey = useRef<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const propertyLink = `/properties/${encodeURIComponent(propertyId)}`;

  async function send() {
    if (!user || sending || !listing.data?.can_send) return;
    setSending(true);
    setError("");
    submissionKey.current ??= crypto.randomUUID();
    try {
      const result = await sendInterest(user, propertyId, submissionKey.current);
      submissionKey.current = null;
      queryClient.setQueryData(listingInterestKey(user, propertyId), {
        can_send: false,
        reason: "open_request",
        latest: result,
      });
      toast.success("Interest request sent");
    } catch (failure) {
      setError(apiError(failure, "The request could not be sent. Try again."));
    } finally {
      await refreshInterest(queryClient, user);
      setSending(false);
    }
  }

  if (!available)
    return <p className="subtitle text-xs">Interest requests are unavailable for this listing.</p>;
  if (!user || profile.data?.complete === false) {
    return (
      <Button
        className="w-full"
        onClick={() =>
          void navigate({
            to: user ? "/complete-profile" : "/login",
            search: { redirect: propertyLink },
          })
        }
      >
        {user ? "Complete Profile to Send Interest" : "Send Interest Request"} <ArrowRight />
      </Button>
    );
  }
  if (profile.isError)
    return (
      <p className="form-error" role="alert">
        {apiError(profile.error, "Your account could not be loaded.")}
      </p>
    );
  if (listing.isError)
    return (
      <div>
        <p className="form-error" role="alert">
          {apiError(listing.error, "Request status could not be loaded.")}
        </p>
        <Button variant="outline" className="mt-3" onClick={() => void listing.refetch()}>
          Try again
        </Button>
      </div>
    );
  if (!listing.data)
    return (
      <p className="subtitle text-xs" role="status">
        Checking request status…
      </p>
    );
  if (listing.data.reason === "own_listing")
    return <p className="subtitle text-xs">This is your listing.</p>;
  const latest = listing.data.latest;
  return (
    <div className="stack">
      {latest && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="badge">Request {latest.status.toLowerCase()}</span>
          <Button variant="link" size="sm" asChild>
            <Link to="/requests" search={{ tab: "sent" }}>
              View Requests
            </Link>
          </Button>
        </div>
      )}
      {listing.data.can_send && (
        <Button className="w-full" onClick={() => void send()} disabled={sending}>
          {sending ? "Sending…" : latest ? "Send Another Request" : "Send Interest Request"}
          <ArrowRight />
        </Button>
      )}
      {listing.data.reason === "unavailable" && !latest && (
        <p className="subtitle text-xs">Interest requests are unavailable for this listing.</p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function LiveRequestsPage({ tab }: { tab: InterestDirection }) {
  const user = usePhoneUser();
  const queryClient = useQueryClient();
  const inbox = useInterestInbox(user, tab);
  const [pendingId, setPendingId] = useState<string>();
  const requests = [
    ...new Map(
      inbox.data?.pages.flatMap((page) => page.items.map((item) => [item.id, item] as const)),
    ).values(),
  ];
  async function decision(request: InterestRequest, status: InterestDecision) {
    if (!user || pendingId) return;
    setPendingId(request.id);
    try {
      await decideInterest(user, request.id, status);
      toast.success(`Request ${status.toLowerCase()}`);
    } catch (error) {
      toast.error(apiError(error, "This request could not be updated."));
    } finally {
      await refreshInterest(queryClient, user);
      setPendingId(undefined);
    }
  }
  return (
    <AccountLayout>
      <div className="page-heading">
        <h1>Interest requests.</h1>
      </div>
      <div className="category-tabs">
        <Button variant={tab === "sent" ? "default" : "outline"} asChild>
          <Link to="/requests" search={{ tab: "sent" }}>
            Sent Requests
          </Link>
        </Button>
        <Button variant={tab === "received" ? "default" : "outline"} asChild>
          <Link to="/requests" search={{ tab: "received" }}>
            Received Requests
          </Link>
        </Button>
      </div>
      {!inbox.data && inbox.isError ? (
        <Empty
          title="Requests could not be loaded"
          description={apiError(inbox.error, "Try again in a moment.")}
        >
          <Button variant="outline" onClick={() => void inbox.refetch()}>
            Try again
          </Button>
        </Empty>
      ) : inbox.isPending ? (
        <p role="status">Loading your requests…</p>
      ) : requests.length === 0 ? (
        <Empty
          title="No interest requests yet"
          description={
            tab === "sent"
              ? "Open a property and send an interest request."
              : "Buyer requests for your properties will appear here."
          }
        />
      ) : (
        <div className="stack">
          {requests.map((request) => (
            <article className="panel" key={request.id}>
              <div className="flex justify-between gap-4">
                <h3>{request.property_title}</h3>
                <span className="badge">{request.status}</span>
              </div>
              <p className="subtitle text-xs mb-4">
                {tab === "sent" ? "Seller" : "Buyer"} · {date.format(new Date(request.updated_at))}
              </p>
              <div className="actions">
                {request.status === "Pending" &&
                  (tab === "received" ? (
                    <>
                      <Button
                        size="sm"
                        disabled={Boolean(pendingId) || !request.property_available}
                        onClick={() => void decision(request, "Accepted")}
                      >
                        Accept Request
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={Boolean(pendingId)}
                        onClick={() => void decision(request, "Rejected")}
                      >
                        Reject
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={Boolean(pendingId)}
                      onClick={() => void decision(request, "Withdrawn")}
                    >
                      Withdraw Request
                    </Button>
                  ))}
                {request.conversation_id && (
                  <Button size="sm" asChild>
                    <Link
                      to="/messages/$conversationId"
                      params={{ conversationId: request.conversation_id }}
                    >
                      Open Conversation <ArrowRight />
                    </Link>
                  </Button>
                )}
                {request.property_available && (
                  <Button size="sm" variant="link" asChild>
                    <Link to="/properties/$propertyId" params={{ propertyId: request.property_id }}>
                      View Property
                    </Link>
                  </Button>
                )}
              </div>
            </article>
          ))}
          {inbox.hasNextPage && (
            <Button
              variant="outline"
              disabled={inbox.isFetchingNextPage}
              onClick={() => void inbox.fetchNextPage()}
            >
              {inbox.isFetchNextPageError ? "Retry loading requests" : "Load More Requests"}
            </Button>
          )}
        </div>
      )}
    </AccountLayout>
  );
}

const notificationTitles: Record<InterestNotification["event"], string> = {
  Availability: "Property availability check",
  RefundTicket: "The other participant requested a refund",
  DealClosed: "Your deal was cancelled",
  RefundReview: "Your deal was submitted for review",
  Pending: "New interest request",
  Accepted: "Your interest request was accepted",
  Rejected: "Your interest request was declined",
  Withdrawn: "An interest request was withdrawn",
  Closed: "An interest request was closed",
};

export function LiveNotificationsPage() {
  const user = usePhoneUser();
  const notifications = useInterestNotifications(user);
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const items = [
    ...new Map(
      notifications.data?.pages.flatMap((page) =>
        page.items.map((item) => [item.id, item] as const),
      ),
    ).values(),
  ];
  async function read(id?: string) {
    if (!user || saving) return;
    setSaving(true);
    try {
      await readInterestNotifications(user, id);
      await refreshInterest(queryClient, user);
    } catch (error) {
      toast.error(apiError(error, "Your notifications could not be updated."));
    } finally {
      setSaving(false);
    }
  }
  return (
    <AccountLayout>
      <div className="page-heading">
        <h1>Notifications.</h1>
        {items.length > 0 && (
          <Button variant="outline" size="sm" disabled={saving} onClick={() => void read()}>
            Mark All Read
          </Button>
        )}
      </div>
      {!notifications.data && notifications.isError ? (
        <Empty
          title="Notifications could not be loaded"
          description={apiError(notifications.error, "Try again in a moment.")}
        >
          <Button variant="outline" onClick={() => void notifications.refetch()}>
            Try again
          </Button>
        </Empty>
      ) : notifications.isPending ? (
        <p role="status">Loading your notifications…</p>
      ) : items.length === 0 ? (
        <Empty
          title="No notifications yet"
          description="Availability reminders, interest requests and deal updates will appear here."
        />
      ) : (
        <div className="stack">
          {items.map((item) => (
            <article className="panel" key={item.id}>
              <div className="flex justify-between gap-4">
                <h3>{notificationTitles[item.event]}</h3>
                {!item.read && <span className="badge gold">New</span>}
              </div>
              <p className="subtitle text-xs mb-4">
                {item.property_title} · {date.format(new Date(item.created_at))}
              </p>
              {item.availability && user && (
                <AvailabilityActions key={`${user.uid}:${item.id}`} user={user} notice={item} />
              )}
              <div className="actions">
                {!item.availability && (
                  <Button variant="link" size="sm" asChild>
                    {item.deal_id &&
                    ["RefundTicket", "DealClosed", "RefundReview"].includes(item.event) ? (
                      <Link to="/deals/$dealId/refund" params={{ dealId: item.deal_id }}>
                        View refund <ArrowRight />
                      </Link>
                    ) : (
                      <Link to="/requests" search={{ tab: item.direction }}>
                        View Requests <ArrowRight />
                      </Link>
                    )}
                  </Button>
                )}
                {!item.read && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() => void read(item.id)}
                  >
                    Mark Read
                  </Button>
                )}
              </div>
            </article>
          ))}
          {notifications.hasNextPage && (
            <Button
              variant="outline"
              disabled={notifications.isFetchingNextPage}
              onClick={() => void notifications.fetchNextPage()}
            >
              {notifications.isFetchNextPageError
                ? "Retry loading notifications"
                : "Load More Notifications"}
            </Button>
          )}
        </div>
      )}
    </AccountLayout>
  );
}
