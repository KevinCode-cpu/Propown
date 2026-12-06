import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Bell,
  Check,
  Heart,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Search,
  Wallet,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { AccountLayout } from "@/components/marketplace/shell";
import { Dialog, Empty, PropertyCard, act } from "@/components/marketplace/shared";
import {
  dealService,
  notificationService,
  propertyService,
  recentlyViewedService,
  requestService,
  useMarketplace,
} from "@/services/store";
import { compactPrice, currency, mutuallyConfirmed } from "@/services/rules";
import type { PropertyStatus } from "@/services/types";
import { isDemoMode } from "@/services/mode";
import { apiError, usePhoneUser } from "@/services/accounts";
import {
  useClearRecentlyViewed,
  useRecentlyViewed,
  useSavedProperties,
} from "@/services/buyer-activity";
import {
  refreshListings,
  updateListingStatus,
  useSellerListings,
  type SellerStatusAction,
} from "@/services/seller";
import { ListingAvailabilityCheck } from "./availability";
import { toast } from "sonner";
export function DashboardPage() {
  const s = useMarketplace();
  const u = s.session;
  const [tab, setTab] = useState("buyer");
  if (!u) return null;
  const own = s.properties.filter((p) => p.owner === u.id);
  const requests = s.requests.filter((r) =>
    tab === "buyer" ? r.buyer === u.id : own.some((p) => p.id === r.propertyId),
  );
  const conversations = s.conversations.filter(
    (c) => (c.buyer === u.id || c.seller === u.id) && !c.closed,
  );
  const deals = s.deals.filter((d) => (d.buyer === u.id || d.seller === u.id) && !d.cancelled);
  const stats =
    tab === "buyer"
      ? [
          {
            title: "Saved properties",
            value: (s.saved[u.id] ?? []).length,
            to: "/saved",
            icon: Heart,
          },
          { title: "Interest requests", value: requests.length, to: "/requests", icon: Search },
          {
            title: "Conversations",
            value: conversations.length,
            to: "/messages",
            icon: MessageSquare,
          },
          {
            title: "Confirmed deals",
            value: deals.filter(mutuallyConfirmed).length,
            to: "/deals",
            icon: Wallet,
          },
        ]
      : [
          { title: "Total listings", value: own.length, to: "/my-listings", icon: LayoutDashboard },
          {
            title: "Available land",
            value: own.filter((p) => p.status === "Available").length,
            to: "/my-listings",
            icon: Search,
          },
          {
            title: "Reserved listings",
            value: own.filter((p) => p.status === "Reserved").length,
            to: "/my-listings",
            icon: Wallet,
          },
          {
            title: "Sold listings",
            value: own.filter((p) => p.status === "Sold").length,
            to: "/my-listings",
            icon: Check,
          },
        ];
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <div className="eyebrow">Your Propown workspace</div>
          <h1>Hello, {u.profile.name}.</h1>
          <p className="subtitle">Your land, listings and connections in one place.</p>
        </div>
        <Button asChild>
          <Link to="/sell">
            <Plus />
            List Land
          </Link>
        </Button>
      </div>
      <div className="category-tabs">
        <Button variant={tab === "buyer" ? "default" : "outline"} onClick={() => setTab("buyer")}>
          Buying
        </Button>
        <Button variant={tab === "seller" ? "default" : "outline"} onClick={() => setTab("seller")}>
          Selling
        </Button>
      </div>
      <div className="stat-grid">
        {stats.map((stat) => (
          <Link
            className="stat-card"
            to={stat.to as "/saved" | "/requests" | "/messages" | "/deals" | "/my-listings"}
            key={stat.title}
          >
            <stat.icon />
            <strong>{stat.value}</strong>
            <span>{stat.title}</span>
          </Link>
        ))}
      </div>
      <div className="section-heading mt-9">
        <h3>Recent interest requests</h3>
        <Button variant="link" size="sm" asChild>
          <Link to="/requests">
            View requests <ArrowRight />
          </Link>
        </Button>
      </div>
      {requests.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Property</th>
                <th>Date</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {requests.slice(0, 5).map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link to="/properties/$propertyId" params={{ propertyId: r.propertyId }}>
                      {s.properties.find((p) => p.id === r.propertyId)?.title}
                    </Link>
                  </td>
                  <td>{r.created}</td>
                  <td>
                    <span className="badge">{r.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title="Your next connection starts here"
          description="Browse available land or publish a listing to begin."
        >
          <Button asChild variant="outline">
            <Link to="/buy">Explore Land</Link>
          </Button>
        </Empty>
      )}
      <div className="notice mt-6">
        <Bell />
        <span>
          Demo Buyer and Demo Seller are separate fictional people. Switch accounts in the top-right
          menu to test both sides. Any individual account can buy and sell.
        </span>
      </div>
    </AccountLayout>
  );
}
export function BuyerActivityPage({ view }: { view: "saved" | "recent" }) {
  const s = useMarketplace();
  const user = usePhoneUser();
  const viewingSaved = view === "saved";
  const saved = useSavedProperties(viewingSaved ? user : null);
  const recent = useRecentlyViewed(viewingSaved ? null : user);
  const activity = viewingSaved ? saved : recent;
  const clear = useClearRecentlyViewed();
  const [confirmClear, setConfirmClear] = useState(false);
  const ids = s.session
    ? viewingSaved
      ? s.saved[s.session.id]
      : s.recentlyViewed?.[s.session.id]
    : [];
  const demoProperties = (ids ?? []).flatMap((id) => {
    const property = s.properties.find((item) => item.id === id && item.status === "Available");
    return property ? [property] : [];
  });
  const properties = isDemoMode
    ? demoProperties
    : viewingSaved
      ? [
          ...new Map(
            saved.data?.pages.flatMap((page) => page.items.map((item) => [item.id, item] as const)),
          ).values(),
        ]
      : (recent.data ?? []);
  const loading = !isDemoMode && activity.isPending;
  const failed = !isDemoMode && activity.isError && !activity.data;

  async function clearHistory() {
    if (isDemoMode) recentlyViewedService.clear();
    else if (user) await clear.mutateAsync(user);
    setConfirmClear(false);
  }

  return (
    <AccountLayout>
      <div className="page-heading">
        <h1>{viewingSaved ? "Saved properties" : "Recently viewed"}</h1>
        <div className="actions">
          {!viewingSaved && properties.length > 0 && (
            <Button variant="outline" onClick={() => setConfirmClear(true)}>
              Clear history
            </Button>
          )}
          <Button variant="outline" asChild>
            <Link to="/buy">
              Browse land <ArrowRight />
            </Link>
          </Button>
        </div>
      </div>
      <nav className="category-tabs" aria-label="Your properties">
        <Button variant={viewingSaved ? "categoryActive" : "category"} asChild>
          <Link to="/saved" activeOptions={{ exact: true }}>
            Saved
          </Link>
        </Button>
        <Button variant={!viewingSaved ? "categoryActive" : "category"} asChild>
          <Link to="/recently-viewed" activeOptions={{ exact: true }}>
            Recently viewed
          </Link>
        </Button>
      </nav>
      {loading && (
        <p role="status" className="subtitle">
          Loading properties…
        </p>
      )}
      {failed && (
        <Empty title="Properties could not be loaded" description="Try again to reload this list.">
          <Button variant="outline" onClick={() => void activity.refetch()}>
            Try again
          </Button>
        </Empty>
      )}
      {!loading &&
        !failed &&
        (properties.length > 0 ? (
          <div className="property-grid">
            {properties.map((property) => (
              <PropertyCard key={property.id} property={property} />
            ))}
          </div>
        ) : (
          <Empty
            title={viewingSaved ? "Nothing saved yet" : "No recently viewed properties"}
            description={
              viewingSaved
                ? "Select the heart on a listing to save it here."
                : "Open a listing while signed in to find it here later."
            }
          />
        ))}
      {!isDemoMode && viewingSaved && saved.hasNextPage && (
        <div className="actions mt-5">
          <Button
            variant="outline"
            onClick={() => void saved.fetchNextPage()}
            disabled={saved.isFetchingNextPage}
          >
            {saved.isFetchingNextPage
              ? "Loading…"
              : saved.isFetchNextPageError
                ? "Retry loading more"
                : "Load more saved properties"}
          </Button>
        </div>
      )}
      {confirmClear && (
        <Dialog title="Clear recently viewed properties?" onClose={() => setConfirmClear(false)}>
          <p className="subtitle mb-4">This clears the viewing history for your account.</p>
          <Button
            disabled={clear.isPending}
            onClick={() =>
              void clearHistory().catch((error) =>
                toast.error(apiError(error, "Viewing history could not be cleared.")),
              )
            }
          >
            Clear history
          </Button>
        </Dialog>
      )}
    </AccountLayout>
  );
}
export function ListingsPage() {
  const s = useMarketplace();
  const user = usePhoneUser();
  const live = useSellerListings(user);
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState("All");
  const [sold, setSold] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const properties = (
    isDemoMode ? s.properties.filter((p) => p.owner === s.session?.id) : (live.data ?? [])
  ).filter((p) => filter === "All" || p.status === filter);
  const statuses: PropertyStatus[] = [
    "Draft",
    "Available",
    "Negotiating",
    "Reserved",
    "Awaiting Confirmation",
    "Sold",
    "Inactive",
    "Withdrawn",
  ];
  async function changeStatus(id: string, status: SellerStatusAction, message: string) {
    if (isDemoMode) {
      act(() => propertyService.status(id, status, status === "Sold"), message);
      setSold(null);
      return;
    }
    if (!user || saving) return;
    setSaving(true);
    try {
      await updateListingStatus(user, id, status);
      await refreshListings(queryClient, user, id);
      toast.success(message);
      setSold(null);
    } catch (error) {
      toast.error(apiError(error, "The listing status could not be changed."));
    } finally {
      setSaving(false);
    }
  }
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <h1>My listings.</h1>
          <p className="subtitle">Keep your land information and availability up to date.</p>
        </div>
        <Button asChild>
          <Link to="/sell">
            <Plus />
            New Listing
          </Link>
        </Button>
      </div>
      <select
        aria-label="Filter my listings"
        className="mb-6 max-w-56"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      >
        <option>All</option>
        {statuses.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      {!isDemoMode && live.isPending ? (
        <p role="status">Loading your listings…</p>
      ) : !isDemoMode && live.isError ? (
        <Empty
          title="Listings could not be loaded"
          description={apiError(live.error, "Try again in a moment.")}
        >
          <Button variant="outline" onClick={() => void live.refetch()}>
            Try again
          </Button>
        </Empty>
      ) : properties.length === 0 ? (
        <Empty
          title="No listings here yet"
          description="Create your first listing to connect with buyers."
        >
          <Button asChild>
            <Link to="/sell">List Land</Link>
          </Button>
        </Empty>
      ) : (
        <div className="stack">
          {properties.map((p) => (
            <article className="panel" key={p.id}>
              <div className="flex justify-between gap-4 mb-3">
                <h3>
                  {isDemoMode ||
                  (p.status === "Available" && !("admin_hidden" in p && p.admin_hidden)) ? (
                    <Link to="/properties/$propertyId" params={{ propertyId: p.id }}>
                      {p.title}
                    </Link>
                  ) : (
                    p.title || "Untitled draft"
                  )}
                </h3>
                <span className="badge">
                  {"admin_hidden" in p && p.admin_hidden ? "Hidden by moderation" : p.status}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mb-4">
                {p.area} {p.unit} · {compactPrice(p.area * p.pricePerUnit)} · {p.district}
              </p>
              <div className="actions">
                {(isDemoMode ||
                  (p.status === "Available" && !("admin_hidden" in p && p.admin_hidden))) && (
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/properties/$propertyId" params={{ propertyId: p.id }}>
                      View Property
                    </Link>
                  </Button>
                )}
                {(isDemoMode || ["Draft", "Available", "Inactive"].includes(p.status)) && (
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/my-listings/$propertyId/edit" params={{ propertyId: p.id }}>
                      Edit
                    </Link>
                  </Button>
                )}
                {isDemoMode && (
                  <Button variant="ghost" size="sm" asChild>
                    <Link to="/requests">Interest Requests</Link>
                  </Button>
                )}
                {!isDemoMode && p.status === "Reserved" && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => setSold(p.id)}
                  >
                    Mark as Sold
                  </Button>
                )}
                {(isDemoMode
                  ? p.status !== "Draft"
                  : ["Available", "Inactive"].includes(p.status)) && (
                  <>
                    {(isDemoMode || p.status === "Inactive") && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={saving}
                        onClick={() =>
                          void changeStatus(p.id, "Available", "Availability confirmed")
                        }
                      >
                        Confirm Availability
                      </Button>
                    )}
                    {p.status !== "Sold" && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={saving}
                        onClick={() => setSold(p.id)}
                      >
                        Mark as Sold
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={saving}
                      onClick={() => void changeStatus(p.id, "Withdrawn", "Listing withdrawn")}
                    >
                      Withdraw
                    </Button>
                  </>
                )}
              </div>
              {!isDemoMode &&
                user &&
                ["Available", "Reserved", "Negotiating", "Awaiting Confirmation"].includes(
                  p.status,
                ) && <ListingAvailabilityCheck key={`${user.uid}:${p.id}`} user={user} id={p.id} />}
            </article>
          ))}
        </div>
      )}
      {sold && (
        <Dialog title="Confirm that this land is sold?" onClose={() => setSold(null)}>
          <p>
            This is your explicit seller confirmation. The listing will be marked Sold and removed
            from public search. A confirmed deal or commission payment alone never marks land sold.
          </p>
          <div className="actions">
            <Button variant="outline" onClick={() => setSold(null)}>
              Not Yet
            </Button>
            <Button
              disabled={saving}
              onClick={() => void changeStatus(sold, "Sold", "Property marked as sold")}
            >
              Yes, Mark Sold
            </Button>
          </div>
        </Dialog>
      )}
    </AccountLayout>
  );
}
export function RequestsPage() {
  const s = useMarketplace();
  const [tab, setTab] = useState(s.session?.perspective === "seller" ? "received" : "sent");
  useEffect(
    () => setTab(s.session?.perspective === "seller" ? "received" : "sent"),
    [s.session?.id, s.session?.perspective],
  );
  const requests = s.requests.filter((r) =>
    tab === "sent"
      ? r.buyer === s.session?.id
      : s.properties.some((p) => p.id === r.propertyId && p.owner === s.session?.id),
  );
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <h1>Interest requests.</h1>
          <p className="subtitle">A first step toward a direct connection.</p>
        </div>
      </div>
      <div className="category-tabs">
        <Button variant={tab === "sent" ? "default" : "outline"} onClick={() => setTab("sent")}>
          Sent Requests
        </Button>
        <Button
          variant={tab === "received" ? "default" : "outline"}
          onClick={() => setTab("received")}
        >
          Received Requests
        </Button>
      </div>
      {requests.length ? (
        <div className="stack">
          {requests.map((r) => {
            const p = s.properties.find((p) => p.id === r.propertyId);
            const c = s.conversations.find((c) => c.requestId === r.id);
            return (
              <article className="panel" key={r.id}>
                <div className="flex justify-between gap-4">
                  <h3>{p?.title}</h3>
                  <span className="badge">{r.status}</span>
                </div>
                <p className="subtitle text-xs mb-4">
                  {tab === "sent" ? "Seller #1024" : "Buyer #2056"} · {r.created}
                </p>
                <div className="actions">
                  {r.status === "Pending" &&
                    (tab === "received" ? (
                      <>
                        <Button
                          size="sm"
                          onClick={() =>
                            act(
                              () => requestService.respond(r.id, "Accepted"),
                              "Request accepted; anonymous conversation opened",
                            )
                          }
                        >
                          Accept Request
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => act(() => requestService.respond(r.id, "Rejected"))}
                        >
                          Reject
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => act(() => requestService.respond(r.id, "Withdrawn"))}
                      >
                        Withdraw Request
                      </Button>
                    ))}
                  {c && (
                    <Button asChild>
                      <Link to="/messages/$conversationId" params={{ conversationId: c.id }}>
                        Open Conversation <ArrowRight />
                      </Link>
                    </Button>
                  )}
                  <Button variant="link" size="sm" asChild>
                    <Link to="/properties/$propertyId" params={{ propertyId: r.propertyId }}>
                      View Property
                    </Link>
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <Empty
          title="No interest requests yet"
          description={
            tab === "sent"
              ? "Open a property and send an interest request."
              : "Buyer requests for your properties will appear here."
          }
        />
      )}
    </AccountLayout>
  );
}
export function NotificationsPage() {
  const s = useMarketplace();
  const [sold, setSold] = useState<string | null>(null);
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <h1>Notifications.</h1>
          <p className="subtitle">Your connections and listing updates.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => notificationService.readAll()}>
          Mark all read
        </Button>
      </div>
      <div className="stack">
        {s.notices
          .filter((n) => n.recipient === s.session?.id)
          .map((n) => (
            <div className="panel" key={n.id}>
              <div className="flex justify-between gap-4">
                <h3>{n.title}</h3>
                {!n.read && <span className="badge gold">New</span>}
              </div>
              <p className="subtitle text-xs mb-4">{n.detail}</p>
              <Button variant="link" size="sm" asChild>
                <Link
                  to={
                    n.target === "requests"
                      ? "/requests"
                      : n.target === "messages"
                        ? "/messages"
                        : n.target === "deals"
                          ? "/deals"
                          : "/my-listings"
                  }
                >
                  View Update <ArrowRight />
                </Link>
              </Button>
            </div>
          ))}
        {s.properties
          .filter(
            (p) =>
              p.owner === s.session?.id &&
              ["Available", "Negotiating", "Reserved", "Awaiting Confirmation"].includes(p.status),
          )
          .slice(0, 2)
          .map((p) => (
            <div className="panel" key={p.id}>
              <h3>
                Has your {p.title}, measuring {p.area} {p.unit}, been sold?
              </h3>
              <p className="subtitle text-xs mb-4">
                No response never automatically marks your land sold.
              </p>
              <div className="actions">
                <Button size="sm" onClick={() => setSold(p.id)}>
                  Yes, Sold
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    act(() => propertyService.status(p.id, "Reserved"), "Transaction in progress")
                  }
                >
                  Transaction in Progress
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    act(() => propertyService.status(p.id, "Available"), "Availability confirmed")
                  }
                >
                  No, Still Available
                </Button>
              </div>
            </div>
          ))}
      </div>
      {sold && (
        <Dialog title="Confirm the property is sold" onClose={() => setSold(null)}>
          <p>Your explicit confirmation removes this listing from public search.</p>
          <div className="actions">
            <Button variant="outline" onClick={() => setSold(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                act(() => propertyService.status(sold, "Sold", true), "Property marked as sold");
                setSold(null);
              }}
            >
              Confirm Sold
            </Button>
          </div>
        </Dialog>
      )}
    </AccountLayout>
  );
}
export function PaymentsPage() {
  const s = useMarketplace();
  const [tab, setTab] = useState("payments");
  const records = s.session ? dealService.paymentRecords() : [];
  return (
    <AccountLayout>
      <div className="page-heading">
        <div>
          <h1>Payments & refunds.</h1>
          <p className="subtitle">Demonstration activity only. No real transactions or receipts.</p>
        </div>
      </div>
      <div className="category-tabs">
        <Button
          variant={tab === "payments" ? "default" : "outline"}
          onClick={() => setTab("payments")}
        >
          Commission Payments
        </Button>
        <Button
          variant={tab === "refunds" ? "default" : "outline"}
          onClick={() => setTab("refunds")}
        >
          Refunds
        </Button>
      </div>
      {records.filter((r) => tab === "payments" || r.refund > 0).length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Deal</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Reference</th>
              </tr>
            </thead>
            <tbody>
              {records
                .filter((r) => tab === "payments" || r.refund > 0)
                .map((r) => (
                  <tr key={r.deal.id}>
                    <td>
                      <Link to="/deals/$dealId" params={{ dealId: r.deal.id }}>
                        {r.deal.id.toUpperCase()}
                      </Link>
                    </td>
                    <td>{currency(tab === "payments" ? r.amount : r.refund)}</td>
                    <td>
                      <span className="badge">
                        {tab === "payments" ? "Demo Paid" : "Demo Refunded"}
                      </span>
                    </td>
                    <td>DEMO-{r.deal.id.toUpperCase()}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title="No demonstration transactions"
          description="Your commission payments and refunds will appear here after a deal."
        />
      )}
    </AccountLayout>
  );
}
