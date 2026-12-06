import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { useState } from "react";
import { toast } from "sonner";
import { Dialog } from "@/components/marketplace/shared";
import { Button } from "@/components/ui/button";
import { apiError } from "@/services/accounts";
import {
  answerAvailability,
  checkAvailability,
  type AvailabilityAnswer,
  type InterestNotification,
} from "@/services/interest";
import { refreshListings } from "@/services/seller";

const answerLabels = {
  sold: "Yes, sold",
  in_progress: "Transaction in progress",
  available: "No, still available",
} satisfies Record<AvailabilityAnswer, string>;

export function AvailabilityActions({
  user,
  notice,
  onUpdate,
}: {
  user: User;
  notice: InterestNotification;
  onUpdate?: (value: InterestNotification) => void;
}) {
  const cache = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [confirmSale, setConfirmSale] = useState(false);
  const [error, setError] = useState("");
  const info = notice.availability;
  if (!info) return null;
  async function reply(answer: AvailabilityAnswer) {
    if (!info || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await answerAvailability(user, notice.id, answer);
      onUpdate?.(result);
      const status = result.availability?.resulting_status;
      toast.success(
        status === "Reserved" && answer === "available"
          ? "Availability recorded. The deal still reserves this listing."
          : `Listing status: ${status}`,
      );
      await refreshListings(cache, user, info.property_id);
    } catch (failure) {
      setError(apiError(failure, "Could not record the availability response."));
      await refreshListings(cache, user, info.property_id);
    } finally {
      setSaving(false);
      setConfirmSale(false);
    }
  }
  return (
    <div className="space-y-3">
      <p className="text-sm">
        {info.area} {info.unit} · {info.district} · {info.status}
      </p>
      {info.closed ? (
        <p className="subtitle">
          {info.answer
            ? `You answered “${answerLabels[info.answer]}”.`
            : "This check closed after the listing was updated."}
        </p>
      ) : (
        <>
          <p>Has this land been sold?</p>
          <div className="actions">
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => setConfirmSale(true)}
            >
              {answerLabels.sold}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => void reply("in_progress")}
            >
              {answerLabels.in_progress}
            </Button>
            <Button size="sm" disabled={saving} onClick={() => void reply("available")}>
              {answerLabels.available}
            </Button>
          </div>
          {info.reminder_count > 1 && <p className="subtitle">Reminder {info.reminder_count}</p>}
        </>
      )}
      {notice.deal_id && info.status === "Reserved" && (
        <p className="text-sm">
          This deal reserves the listing until it is resolved.{" "}
          <Link
            className="text-primary underline"
            to="/deals/$dealId"
            params={{ dealId: notice.deal_id }}
          >
            View deal
          </Link>
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {confirmSale && (
        <Dialog title="Mark this land as sold?" onClose={() => !saving && setConfirmSale(false)}>
          <p>{notice.property_title} will be marked sold. Availability reminders will stop.</p>
          <div className="actions">
            <Button variant="outline" disabled={saving} onClick={() => setConfirmSale(false)}>
              Go back
            </Button>
            <Button disabled={saving} onClick={() => void reply("sold")}>
              Confirm sale
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function ListingAvailabilityCheck({ user, id }: { user: User; id: string }) {
  const [notice, setNotice] = useState<InterestNotification | null>(null);
  const [busy, setBusy] = useState(false);
  const cache = useQueryClient();
  async function open() {
    setBusy(true);
    try {
      setNotice(await checkAvailability(user, id));
      await refreshListings(cache, user, id);
    } catch (error) {
      toast.error(apiError(error, "Could not open the availability check."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-3">
      {notice && !notice.availability?.closed ? (
        <section className="border-t border-border pt-3">
          <AvailabilityActions user={user} notice={notice} onUpdate={setNotice} />
          <Button size="sm" variant="link" onClick={() => setNotice(null)}>
            Close check
          </Button>
        </section>
      ) : (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void open()}>
          {busy ? "Opening…" : "Check availability"}
        </Button>
      )}
    </div>
  );
}
