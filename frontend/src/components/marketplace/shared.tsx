import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Heart,
  ImageIcon,
  MapPin,
  Maximize,
  Route,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { isSamplePhoto } from "@/services/api";
import { apiError, useAccount, usePhoneUser } from "@/services/accounts";
import { useChangeSavedProperty, useSavedPropertyIds } from "@/services/buyer-activity";
import { savedService, useMarketplace } from "@/services/store";
import { isDemoMode } from "@/services/mode";
import { compactPrice, convertArea, currency } from "@/services/rules";
import type { Property } from "@/services/types";
import { toast } from "sonner";
import type { ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
export function act(action: () => void, success?: string) {
  try {
    action();
    if (success) toast.success(success);
    return true;
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Something went wrong. Please try again.");
    return false;
  }
}
export function PhotoPlaceholder({
  category = "Residential",
  large = false,
}: {
  category?: string;
  large?: boolean;
}) {
  return (
    <div className="photo-placeholder" data-category={category}>
      <ImageIcon strokeWidth={1.3} />
      <span>{category} land</span>
      <span className="placeholder-caption">
        {large ? "Photos will appear when provided by the seller" : "No photograph provided"}
      </span>
    </div>
  );
}
export function PropertyPhoto({
  src,
  title,
  loading,
  className = "h-full w-full object-cover",
}: {
  src: string;
  title: string;
  loading?: "eager" | "lazy";
  className?: string;
}) {
  return (
    <img
      className={className}
      src={src}
      alt={isSamplePhoto(src) ? `Illustrative land image for ${title}` : title}
      loading={loading}
      decoding="async"
    />
  );
}
export function SaveButton({ id, compact = true }: { id: string; compact?: boolean }) {
  const s = useMarketplace();
  const navigate = useNavigate();
  const user = usePhoneUser();
  const account = useAccount();
  const liveIds = useSavedPropertyIds(account.data?.complete ? user : null);
  const change = useChangeSavedProperty();
  const saved = isDemoMode
    ? Boolean(s.session && (s.saved[s.session.id] ?? []).includes(id))
    : Boolean(liveIds.data?.includes(id));
  const label = saved ? "Remove from saved properties" : "Save property";
  const propertyPath = `/properties/${encodeURIComponent(id)}`;

  async function toggle() {
    if (isDemoMode) {
      if (s.session) act(() => savedService.toggle(id));
      else void navigate({ to: "/login", search: { redirect: propertyPath } });
      return;
    }
    if (!user) {
      void navigate({ to: "/login", search: { redirect: propertyPath } });
      return;
    }
    if (account.isError) {
      toast.error(apiError(account.error, "Your account could not be loaded. Try again."));
      void account.refetch();
      return;
    }
    if (!account.data?.complete) {
      void navigate({ to: "/complete-profile", search: { redirect: propertyPath } });
      return;
    }
    if (!liveIds.data) {
      const retry = await liveIds.refetch();
      if (!retry.data) {
        toast.error(apiError(retry.error, "Saved properties could not be loaded. Try again."));
        return;
      }
      await change.mutateAsync({ user, id, saved: !retry.data.includes(id) });
      return;
    }
    await change.mutateAsync({ user, id, saved: !saved });
  }

  return (
    <Button
      variant={compact ? "ghost" : "outline"}
      size={compact ? "icon" : "default"}
      className={compact ? `card-save ${saved ? "saved" : ""}` : "mt-3 w-full"}
      title={label}
      aria-label={label}
      disabled={
        change.isPending ||
        (!isDemoMode && !!user && (account.isPending || (liveIds.isFetching && !liveIds.data)))
      }
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void toggle().catch((error) =>
          toast.error(apiError(error, "Could not update saved properties.")),
        );
      }}
    >
      <Heart className={saved ? "fill-current" : undefined} aria-hidden="true" />
      {!compact && (saved ? "Remove from saved" : "Save property")}
    </Button>
  );
}
export function PropertyCard({
  property: p,
  unit,
}: {
  property: Omit<Property, "owner">;
  unit?: Property["unit"];
}) {
  const s = useMarketplace();
  const displayUnit = unit ?? s.unit;
  const area = convertArea(p.area, p.unit, displayUnit);
  const photo = p.photos?.[0];
  const sample = isSamplePhoto(photo);
  return (
    <article className="property-card">
      <div className="property-media">
        <Link
          to="/properties/$propertyId"
          params={{ propertyId: p.id }}
          aria-label={`View ${p.title}`}
        >
          {photo ? (
            <PropertyPhoto src={photo} title={p.title} loading="lazy" />
          ) : (
            <PhotoPlaceholder category={p.category} />
          )}
        </Link>
        <SaveButton id={p.id} />
      </div>
      <div className="card-body">
        <p className="card-category">{p.category}</p>
        <p className="card-location">
          <MapPin />
          {p.locality}, {p.district}, {p.state}
        </p>
        <Link className="card-title" to="/properties/$propertyId" params={{ propertyId: p.id }}>
          {p.title}
        </Link>
        <div className="card-facts">
          <span>
            <Maximize />
            {area === null
              ? `${p.area} ${p.unit}`
              : `${area < 0.0001 ? "<0.0001" : +area.toFixed(4)} ${displayUnit}`}
          </span>
          {p.distance != null && (
            <span>
              <Route />
              About {p.distance.toFixed(1)} km away
            </span>
          )}
        </div>
        <div className="card-price">
          <div>
            <strong>{compactPrice(p.area * p.pricePerUnit)}</strong>
            <small>
              {currency(area ? (p.area * p.pricePerUnit) / area : p.pricePerUnit)} /{" "}
              {area ? displayUnit : p.unit}
            </small>
          </div>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/properties/$propertyId" params={{ propertyId: p.id }}>
              View details <ArrowUpRight />
            </Link>
          </Button>
        </div>
      </div>
      <div className="card-footer">
        {sample ? (
          <span>Sample listing</span>
        ) : (
          <>
            <span>Seller details private</span>
            <span>Availability checked {p.confirmed}</span>
          </>
        )}
      </div>
    </article>
  );
}
export function Empty({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <MapPin strokeWidth={1.4} />
      <h3>{title}</h3>
      <p>{description}</p>
      {children}
    </div>
  );
}
export function SafetyNotice() {
  return (
    <div className="notice">
      <ShieldCheck />
      <span>
        Ownership is self-declared. Propown does not legally verify land ownership. Independently
        inspect the land and verify ownership documents before purchasing.
      </span>
    </div>
  );
}
export function Dialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dialog-overlay" />
        <DialogPrimitive.Content className="dialog marketplace-dialog" aria-describedby={undefined}>
          <DialogPrimitive.Title asChild>
            <h2>{title}</h2>
          </DialogPrimitive.Title>
          <DialogPrimitive.Close asChild>
            <Button variant="ghost" size="icon" className="dialog-close" aria-label="Close dialog">
              <X />
            </Button>
          </DialogPrimitive.Close>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
