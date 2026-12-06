import { useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import type { User } from "firebase/auth";
import { useState, type ReactNode } from "react";
import { Dialog, Empty } from "@/components/marketplace/shared";
import { AccountLayout } from "@/components/marketplace/shell";
import { Button } from "@/components/ui/button";
import { apiError, usePhoneUser } from "@/services/accounts";
import {
  adminKey,
  changeAdminRecord,
  useAdminOverview,
  useAdminPhoto,
  useAdminQuery,
  useAdminRecords,
  type DealReview,
  type Evidence,
  type ListingReview,
  type RecordRow,
  type Section,
} from "@/services/admin";
import { dealCurrency } from "@/services/negotiation";

const sections = {
  overview: "Overview",
  users: "Users",
  listings: "Listings",
  reports: "Reports",
  moderation: "Chat moderation",
  deals: "Deals",
  payments: "Payments and refunds",
  disputes: "Disputes",
  notifications: "Notifications",
  audit: "Audit log",
};
type Tab = keyof typeof sections;
type Fact = [string, ReactNode];
type Change = {
  title: string;
  path: string;
  body: Record<string, string | boolean>;
  instructions?: string;
  bankReference?: boolean;
};
type Review = { type: "listing" | "deal" | "message"; id: string };
const filters: Partial<Record<Section, [string, string][]>> = {
  users: [
    ["active", "Active"],
    ["suspended", "Suspended"],
  ],
  listings: [
    ["hidden", "Hidden by moderation"],
    ["Available", "Available"],
    ["Reserved", "Reserved"],
    ["Sold", "Sold"],
  ],
  reports: [
    ["open", "Open cases"],
    ["Resolved", "Resolved"],
    ["Dismissed", "Dismissed"],
  ],
  disputes: [
    ["open", "Open cases"],
    ["Resolved", "Resolved"],
    ["Dismissed", "Dismissed"],
  ],
  deals: [
    ["OPEN", "Open"],
    ["AWAITING_OTHER_PARTY", "Awaiting other party"],
    ["REVIEW", "Refund review"],
    ["CANCELLED", "Cancelled"],
  ],
  payments: [
    ["refund_attention", "Refunds needing attention"],
    ["upi_review", "UPI receipts awaiting review"],
    ["manual_upi", "Manual UPI"],
    ["razorpay_live", "Razorpay live"],
    ["razorpay_test", "Razorpay test"],
    ["local_test", "Local simulation"],
  ],
  notifications: [["unread", "Unread"]],
};
const defaultFilters: Partial<Record<Section, string>> = { reports: "open", disputes: "open" };
const providerNames: Record<string, string> = {
  local_test: "Local simulation",
  razorpay_test: "Razorpay test",
  razorpay_live: "Razorpay live",
  manual_upi: "Manual UPI",
};
const dateFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});
const date = (value?: string) => value && dateFormat.format(new Date(value));
const paise = (value?: number | string) => {
  if (value == null) return null;
  const amount = BigInt(value);
  return dealCurrency(`${amount / 100n}.${(amount % 100n).toString().padStart(2, "0")}`);
};
const readable = (value?: string) =>
  value &&
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (letter) => letter.toUpperCase());

function Facts({ items }: { items: Fact[] }) {
  return (
    <dl className="grid gap-x-5 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {items
        .filter(([, value]) => value != null && value !== "")
        .map(([label, value]) => (
          <div className="min-w-0" key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function paymentFacts(row: RecordRow): Fact[] {
  return [
    ["Provider", providerNames[row.provider ?? ""]],
    ["Party", readable(row.party)],
    ["Payment status", readable(row.status)],
    ["Commission", paise(row.amount_paise)],
    ["Verified", date(row.verified_at)],
    ["Order reference", row.order_id],
    [
      row.provider === "manual_upi" ? "Submitted bank reference" : "Payment reference",
      row.bank_reference ?? row.payment_id,
    ],
    ["Deal", row.deal_id],
    ["Refund status", readable(row.refund_status)],
    ["Refund amount", paise(row.refund_paise)],
    ["Deduction", paise(row.deduction_paise)],
    [
      "Refund reference",
      row.provider === "manual_upi" ? row.provider_ref?.replace(/^upi_/, "") : row.provider_ref,
    ],
    ["Refund updated", date(row.refund_updated_at)],
  ];
}

function ManualPaymentActions({
  row,
  change,
}: {
  row: RecordRow;
  change: (value: Change) => void;
}) {
  if (row.provider !== "manual_upi" || !row.deal_id || !row.party) return null;
  const path = `deals/${encodeURIComponent(row.deal_id)}/upi/${encodeURIComponent(row.party)}`;
  const reference = row.bank_reference;
  if (row.status === "PROCESSING" && reference) {
    return (
      <>
        <Button
          size="sm"
          onClick={() =>
            change({
              title: "Verify UPI payment",
              path: `${path}/receipt`,
              body: { reference, decision: "verify" },
              instructions: `Match the successful incoming bank credit of ${paise(row.amount_paise)} to reference ${reference} before confirming.`,
            })
          }
        >
          Verify UPI payment
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            change({
              title: "Reject UPI reference",
              path: `${path}/receipt`,
              body: { reference, decision: "reject" },
              instructions: `Review bank reference ${reference} before returning it to the participant for correction.`,
            })
          }
        >
          Reject reference
        </Button>
      </>
    );
  }
  if (row.refund_status === "QUEUED") {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          change({
            title: "Record UPI refund",
            path: `${path}/refund`,
            body: {},
            bankReference: true,
            instructions: `After returning ${paise(row.refund_paise)} to the original payer in your UPI app or bank, enter the outgoing bank reference.`,
          })
        }
      >
        Record UPI refund
      </Button>
    );
  }
  return null;
}

function dealFacts(row: RecordRow): Fact[] {
  return [
    ["Deal", row.id],
    ["Listing", row.property_id],
    ["Confirmed", date(row.confirmed_at)],
    ["Agreement value", row.total_value ? dealCurrency(row.total_value) : null],
    [
      "Commission per party",
      row.commission_per_party ? dealCurrency(row.commission_per_party) : null,
    ],
    ["Status", readable(row.resolution ?? "OPEN")],
    ["Contact authorization", date(row.unlocked_at)],
    ["Refund policy", readable(row.refund_policy)],
  ];
}

function AdminPhoto({ user, listing, photo }: { user: User; listing: string; photo: string }) {
  const result = useAdminPhoto(user, listing, photo);
  if (result.data)
    return (
      <img
        className="h-32 w-full rounded object-cover"
        src={result.data}
        alt="Listing photograph"
      />
    );
  return (
    <p role="status" className="text-sm">
      {result.isError ? "Photo unavailable" : "Loading photo…"}
    </p>
  );
}

function ReviewPanel({
  user,
  review,
  inspect,
  setChange,
  onClose,
}: {
  user: User;
  review: Review;
  inspect: (review: Review) => void;
  setChange: (change: Change) => void;
  onClose: () => void;
}) {
  const id = encodeURIComponent(review.id);
  const path =
    review.type === "listing"
      ? `listings/${id}`
      : review.type === "deal"
        ? `deals/${id}`
        : `reports/${id}/message`;
  const result = useAdminQuery<ListingReview | DealReview | Evidence>(user, path);
  const data = result.data;
  const title =
    data && "listing" in data
      ? data.listing.title
      : data && "deal" in data
        ? data.deal.property_title
        : review.type === "message"
          ? "Reported message"
          : "Review record";
  return (
    <Dialog title={title || "Review record"} onClose={onClose}>
      <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-2">
        {result.isPending && <p role="status">Loading record…</p>}
        {result.isError && (
          <p className="form-error" role="alert">
            {apiError(result.error, "Could not load this record.")}
          </p>
        )}
        {data && "listing" in data && (
          <>
            <Facts
              items={[
                ["Status", data.listing.status],
                ["Visibility", data.listing.admin_hidden ? "Hidden by moderation" : null],
                ["District", data.listing.district],
                ["Area", `${data.listing.area} ${data.listing.unit}`],
                ["Category", data.listing.category],
              ]}
            />
            <p className="whitespace-pre-wrap break-words">{data.listing.description}</p>
            {data.photos.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {data.photos.map((photo) => (
                  <AdminPhoto key={photo} user={user} listing={review.id} photo={photo} />
                ))}
              </div>
            )}
            <section className="space-y-2">
              <h3 className="font-semibold">Suspected duplicate boundaries</h3>
              {data.duplicates.length ? (
                data.duplicates.map((candidate) => (
                  <Button
                    variant="outline"
                    size="sm"
                    key={candidate.id}
                    onClick={() => inspect({ type: "listing", id: String(candidate.id) })}
                  >
                    {candidate.title} · {Math.round(candidate.overlap * 100)}% overlap
                  </Button>
                ))
              ) : (
                <p className="text-sm">No overlapping boundary above the review threshold.</p>
              )}
            </section>
            <Button
              variant="outline"
              onClick={() =>
                setChange(listingChange(review.id, Boolean(data.listing.admin_hidden)))
              }
            >
              {data.listing.admin_hidden ? "Lift moderation hold" : "Hide listing"}
            </Button>
          </>
        )}
        {data && "deal" in data && (
          <>
            <Facts items={dealFacts(data.deal)} />
            <h3 className="font-semibold">Commission and refunds</h3>
            {!data.payments.length && <p className="text-sm">No commission orders yet.</p>}
            {data.payments.map((payment) => (
              <Facts key={payment.order_id} items={paymentFacts(payment)} />
            ))}
            <h3 className="font-semibold">Refund tickets and disputes</h3>
            {!data.tickets.length && !data.disputes.length && (
              <p className="text-sm">No refund tickets or disputes.</p>
            )}
            {data.tickets.map((ticket) => (
              <p key={ticket.party}>
                {readable(ticket.party)} · {date(ticket.created_at)}
              </p>
            ))}
            {data.disputes.map((dispute) => (
              <p className="break-all" key={dispute.id}>
                {dispute.state} · {dispute.id}
              </p>
            ))}
          </>
        )}
        {data && "text" in data && (
          <>
            <p className="whitespace-pre-wrap break-words">{data.text}</p>
            {data.moderated_at ? (
              <p className="text-sm">Removed from chat on {date(data.moderated_at)}.</p>
            ) : (
              <Button
                variant="outline"
                onClick={() => setChange({ title: "Remove reported message", path, body: {} })}
              >
                Remove from chat
              </Button>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

function listingChange(id: string, hidden: boolean): Change {
  return {
    title: hidden ? "Lift moderation hold" : "Hide listing",
    path: `listings/${encodeURIComponent(id)}`,
    body: { hidden: !hidden },
  };
}

function RecordCard({
  row,
  section,
  inspect,
  change,
  navigate,
}: {
  row: RecordRow;
  section: Section;
  inspect: (review: Review) => void;
  change: (change: Change) => void;
  navigate: (tab: Section, search: string) => void;
}) {
  const id = String(row.id ?? "");
  let title: ReactNode;
  let facts: Fact[] = [];
  let actions: ReactNode;
  if (section === "users") {
    title = row.name || "Incomplete account";
    facts = [
      ["Account", row.id],
      ["District", row.district],
      ["State", row.state],
      ["Access", row.is_admin ? "Administrator" : row.active ? "Active" : "Suspended"],
      ["Registered", date(row.registered_at)],
    ];
    if (!row.is_admin)
      actions = (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            change({
              title: row.active ? "Suspend account" : "Restore account",
              path: `users/${id}`,
              body: { active: !row.active },
            })
          }
        >
          {row.active ? "Suspend account" : "Restore account"}
        </Button>
      );
  } else if (section === "listings") {
    title = row.title || "Untitled listing";
    facts = [
      ["Reference", row.id],
      ["District", row.district],
      ["State", row.state],
      ["Listing status", row.status],
      ["Visibility", row.admin_hidden ? "Hidden by moderation" : null],
      ["Seller account", row.owner_id],
    ];
    actions = (
      <Button variant="outline" size="sm" onClick={() => inspect({ type: "listing", id })}>
        Review listing
      </Button>
    );
  } else if (section === "reports" || section === "disputes") {
    title = section === "reports" ? readable(row.category) : "Deal dispute";
    facts = [
      ["Case", row.id],
      ["Status", row.state],
      ["Reported account", row.reported_user_id],
      ["Listing", row.property_id],
      ["Deal", row.deal_id],
      ["Submitted", date(row.created_at)],
    ];
    actions = (
      <>
        {row.property_id && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => inspect({ type: "listing", id: row.property_id! })}
          >
            Review listing
          </Button>
        )}
        {row.reported_user_id && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate("users", row.reported_user_id!)}
          >
            View account
          </Button>
        )}
        {row.message_id && (
          <Button variant="outline" size="sm" onClick={() => inspect({ type: "message", id })}>
            Review reported message
          </Button>
        )}
        {row.deal_id && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => inspect({ type: "deal", id: row.deal_id! })}
          >
            Review deal
          </Button>
        )}
        {(row.state === "Open" || row.state === "In review") &&
          ["In review", "Resolved", "Dismissed"]
            .filter((state) => state !== row.state)
            .map((state) => (
              <Button
                key={state}
                variant="outline"
                size="sm"
                onClick={() =>
                  change({
                    title:
                      state === "In review"
                        ? "Start case review"
                        : state === "Resolved"
                          ? "Resolve case"
                          : "Dismiss case",
                    path: `cases/${section}/${id}`,
                    body: { state, expected_state: row.state! },
                  })
                }
              >
                {state === "In review"
                  ? "Start review"
                  : state === "Resolved"
                    ? "Resolve"
                    : "Dismiss"}
              </Button>
            ))}
      </>
    );
  } else if (section === "moderation") {
    title = "Contact-sharing attempt blocked";
    facts = [
      ["Conversation", row.conversation_id],
      ["Sender account", row.sender_id],
      ["Time", date(row.created_at)],
    ];
    actions = row.sender_id && (
      <Button variant="outline" size="sm" onClick={() => navigate("users", row.sender_id!)}>
        View account
      </Button>
    );
  } else if (section === "deals") {
    title = row.property_title;
    facts = dealFacts(row);
    actions = (
      <Button variant="outline" size="sm" onClick={() => inspect({ type: "deal", id })}>
        Review deal
      </Button>
    );
  } else if (section === "payments") {
    title = row.refund_status
      ? `Refund · ${readable(row.refund_status)}`
      : `Commission · ${readable(row.status)}`;
    facts = paymentFacts(row);
    actions = row.deal_id && (
      <>
        <ManualPaymentActions row={row} change={change} />
        <Button
          variant="outline"
          size="sm"
          onClick={() => inspect({ type: "deal", id: row.deal_id! })}
        >
          Review deal
        </Button>
      </>
    );
  } else if (section === "notifications") {
    title = row.event === "Availability" ? "Availability check" : readable(row.event);
    facts = [
      ["Notification", row.id],
      ["Recipient account", row.recipient_id],
      ["Listing", row.property_id],
      ["Request", row.request_id],
      ["Last activity", date(row.activity_at)],
      ["Read", row.read_at ? date(row.read_at) : "Unread"],
      ["Reminders", row.reminder_count || null],
      ["Seller response", readable(row.answer)],
      ["Result", row.resulting_status],
      ["Closed", date(row.closed_at)],
    ];
  } else {
    title = readable(row.action);
    facts = [
      ["Target", row.target_id],
      ["Administrator", row.actor_id ?? "Database operator"],
      ["Time", date(row.created_at)],
    ];
  }
  return (
    <article className="panel space-y-3">
      <h3 className="font-semibold">{title}</h3>
      <Facts items={facts} />
      {(row.details || row.reason) && (
        <p className="whitespace-pre-wrap break-words">{row.details || row.reason}</p>
      )}
      {actions && <div className="actions">{actions}</div>}
    </article>
  );
}

function AdminRecords({
  user,
  section,
  initialSearch,
  inspect,
  change,
  navigate,
}: {
  user: User;
  section: Section;
  initialSearch: string;
  inspect: (value: Review) => void;
  change: (value: Change) => void;
  navigate: (tab: Section, search: string) => void;
}) {
  const [draft, setDraft] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);
  const [state, setState] = useState(defaultFilters[section] ?? "");
  const [offset, setOffset] = useState(0);
  const result = useAdminRecords(user, section, search, state, offset);
  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setOffset(0);
          setSearch(draft.trim());
        }}
      >
        <label>
          Search {sections[section].toLowerCase()}
          <input
            value={draft}
            className="block"
            maxLength={160}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
        <Button variant="outline" type="submit">
          Search
        </Button>
        {filters[section] && (
          <label>
            Filter
            <select
              value={state}
              className="block"
              onChange={(event) => {
                setState(event.target.value);
                setOffset(0);
              }}
            >
              <option value="">All records</option>
              {filters[section].map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
      </form>
      {result.isPending && <p role="status">Loading records…</p>}
      {result.isError && (
        <p className="form-error" role="alert">
          {apiError(result.error, "Could not load records.")}
        </p>
      )}
      {!!result.data && !result.data.items.length && (
        <Empty title="No records found" description="Try a different search or filter." />
      )}
      {result.data?.items.map((row) => (
        <RecordCard
          key={row.id ?? row.order_id}
          row={row}
          section={section}
          inspect={inspect}
          change={change}
          navigate={navigate}
        />
      ))}
      {(offset > 0 || result.data?.next_offset != null) && (
        <div className="actions">
          <Button
            variant="outline"
            size="sm"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - 20))}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={result.data?.next_offset == null}
            onClick={() => setOffset(result.data?.next_offset ?? offset)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

function ChangeDialog({ user, change, close }: { user: User; change: Change; close: () => void }) {
  const cache = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      await changeAdminRecord(user, change.path, {
        ...change.body,
        ...(change.bankReference ? { reference: reference.trim() } : {}),
        reason: reason.trim(),
      });
      await Promise.all([
        cache.invalidateQueries({ queryKey: adminKey(user) }),
        cache.invalidateQueries({ queryKey: ["public-catalog"] }),
        cache.invalidateQueries({ queryKey: ["public-property"] }),
      ]);
      close();
    } catch (failure) {
      setError(apiError(failure, "The action could not be saved."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={change.title} onClose={() => !busy && close()}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {change.instructions && <p>{change.instructions}</p>}
        {change.bankReference && (
          <label className="block">
            12-digit outgoing UPI bank reference
            <input
              required
              inputMode="numeric"
              pattern="[0-9]{12}"
              maxLength={12}
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
          </label>
        )}
        <label className="block">
          Reason for the audit log
          <textarea
            required
            minLength={3}
            maxLength={900}
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={
            busy ||
            reason.trim().length < 3 ||
            (change.bankReference && !/^[0-9]{12}$/.test(reference))
          }
        >
          {busy ? "Saving…" : "Confirm action"}
        </Button>
      </form>
    </Dialog>
  );
}

function Dashboard({ user }: { user: User }) {
  const result = useAdminOverview(user);
  const [view, setView] = useState<{ tab: Tab; search: string }>({ tab: "overview", search: "" });
  const [review, setReview] = useState<Review>();
  const [change, setChange] = useState<Change>();
  const stats = result.data;
  const requestChange = (value: Change) => {
    setReview(undefined);
    setChange(value);
  };

  if (
    result.isError &&
    isAxiosError(result.error) &&
    [401, 403].includes(result.error.response?.status ?? 0)
  ) {
    return (
      <Empty
        title="Administrator access required"
        description="Sign in with an account that has an administrator role."
      />
    );
  }
  if (!stats || result.isError)
    return result.isError ? (
      <Empty
        title="Administration is unavailable"
        description={apiError(result.error, "Try again in a moment.")}
      >
        <Button onClick={() => void result.refetch()}>Try again</Button>
      </Empty>
    ) : (
      <p role="status">Checking administrator access…</p>
    );

  return (
    <>
      <div className="page-heading">
        <h1>Administration</h1>
      </div>
      <nav className="actions mb-5" aria-label="Administration sections">
        {(Object.keys(sections) as Tab[]).map((tab) => (
          <Button
            key={tab}
            size="sm"
            variant={view.tab === tab ? "default" : "outline"}
            aria-current={view.tab === tab ? "page" : undefined}
            onClick={() => setView({ tab, search: "" })}
          >
            {sections[tab]}
          </Button>
        ))}
      </nav>
      {view.tab === "overview" ? (
        <div className="stack">
          <section className="panel space-y-3">
            <h2 className="font-semibold">Marketplace totals</h2>
            <Facts
              items={[
                ["Registered users", stats.registered_users],
                ["Public listings", stats.public_listings],
                ["Reserved listings", stats.reserved_listings],
                ["Sold listings", stats.sold_listings],
                ["Confirmed deals", stats.confirmed_deals],
                ["Pending reports", stats.pending_reports],
                ["Open disputes", stats.open_disputes],
              ]}
            />
          </section>
          {stats.finance.map((entry) => (
            <section key={entry.provider} className="panel space-y-3">
              <h2 className="font-semibold">{providerNames[entry.provider]}</h2>
              <Facts
                items={[
                  ["Gross commissions", paise(entry.gross_paise)],
                  ["Processed refunds", paise(entry.refunded_paise)],
                  ["Commission deductions retained", paise(entry.deductions_paise)],
                ]}
              />
            </section>
          ))}
        </div>
      ) : (
        <AdminRecords
          key={`${view.tab}:${view.search}`}
          user={user}
          initialSearch={view.search}
          section={view.tab}
          inspect={setReview}
          change={requestChange}
          navigate={(tab, search) => setView({ tab, search })}
        />
      )}
      {review && (
        <ReviewPanel
          key={`${review.type}:${review.id}`}
          user={user}
          review={review}
          inspect={setReview}
          setChange={requestChange}
          onClose={() => setReview(undefined)}
        />
      )}
      {change && <ChangeDialog user={user} change={change} close={() => setChange(undefined)} />}
    </>
  );
}

export function AdminPage() {
  const user = usePhoneUser();
  return (
    <main className="container page-main">
      <AccountLayout>{user && <Dashboard user={user} key={user.uid} />}</AccountLayout>
    </main>
  );
}
