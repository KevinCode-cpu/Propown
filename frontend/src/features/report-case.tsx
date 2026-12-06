import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { useState } from "react";
import { Dialog } from "@/components/marketplace/shared";
import { Button } from "@/components/ui/button";
import { apiError, usePhoneUser } from "@/services/accounts";
import {
  submitCase,
  useOwnDisputes,
  type CaseTarget,
  type Category,
  type Receipt,
} from "@/services/admin";

const categories = {
  misleading: "Misleading listing",
  duplicate: "Suspected duplicate",
  unavailable: "Property no longer available",
  contact_sharing: "Sharing restricted contact details",
  harassment: "Harassment or abuse",
  other: "Other",
} satisfies Record<Category, string>;

export function ReportCase({ target, onClose }: { target: CaseTarget; onClose: () => void }) {
  const user = usePhoneUser();
  const pathname = useLocation({ select: (location) => location.pathname });
  const cache = useQueryClient();
  const choices: Category[] =
    target.type === "listing"
      ? ["misleading", "duplicate", "unavailable", "contact_sharing", "other"]
      : ["harassment", "contact_sharing", "other"];
  const [category, setCategory] = useState<Category>(choices[0]!);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Receipt>();
  const title =
    target.type === "listing"
      ? "Report this listing"
      : target.type === "deal"
        ? "Open a dispute"
        : target.messageId
          ? "Report message"
          : "Report user";

  async function send() {
    if (!user || busy) return;
    setBusy(true);
    setError("");
    try {
      setReceipt(await submitCase(user, target, details.trim(), category));
      if (target.type === "deal")
        await cache.invalidateQueries({ queryKey: ["deal-disputes", user.uid, target.id] });
    } catch (failure) {
      setError(apiError(failure, "Your request could not be submitted."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={title} onClose={() => !busy && onClose()}>
      {!user ? (
        <Button asChild>
          <Link to="/login" search={{ redirect: pathname }}>
            Sign in to continue
          </Link>
        </Button>
      ) : receipt ? (
        <div className="space-y-3">
          <p role="status">Case submitted for review.</p>
          <p className="text-sm break-all">Reference {receipt.id}</p>
          <Button onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          {target.type !== "deal" && (
            <label className="block">
              Reason
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value as Category)}
              >
                {choices.map((choice) => (
                  <option key={choice} value={choice}>
                    {categories[choice]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            Details
            <textarea
              required
              minLength={3}
              maxLength={1000}
              rows={4}
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              placeholder="Tell us what happened"
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy || details.trim().length < 3}>
            {busy ? "Submitting…" : target.type === "deal" ? "Submit dispute" : "Submit report"}
          </Button>
        </form>
      )}
    </Dialog>
  );
}

export function DealDisputes({ id }: { id: string }) {
  const user = usePhoneUser();
  const cases = useOwnDisputes(user, id);
  const [show, setShow] = useState(false);
  return (
    <section className="space-y-2 border-t border-border pt-4">
      <h3 className="font-semibold">Disputes</h3>
      {cases.data?.map((item) => (
        <p className="text-sm break-all" key={item.id}>
          {item.state} · {item.id}
        </p>
      ))}
      {cases.isError && (
        <p className="form-error" role="alert">
          Your disputes could not be loaded.
        </p>
      )}
      {!cases.data?.some((item) => item.state === "Open" || item.state === "In review") && (
        <Button variant="outline" size="sm" onClick={() => setShow(true)}>
          Open a dispute
        </Button>
      )}
      {show && <ReportCase target={{ type: "deal", id }} onClose={() => setShow(false)} />}
    </section>
  );
}
