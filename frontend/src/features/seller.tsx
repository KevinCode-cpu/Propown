import { ClientOnly, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, ImagePlus, Trash2, ArrowUp, Star } from "lucide-react";
import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, Empty, SafetyNotice } from "@/components/marketplace/shared";
import { propertyService, useMarketplace } from "@/services/store";
import { categories, currency, units } from "@/services/rules";
import { LocationFields } from "@/components/marketplace/location-fields";
import { locationParts, stateCenter } from "@/services/locations";
import type { Boundary, Profile, Property, Unit } from "@/services/types";
import { toast } from "sonner";
import { apiError, useAccount, usePhoneUser } from "@/services/accounts";
import { isDemoMode } from "@/services/mode";
import {
  imagePreview,
  refreshListings,
  saveSellerListing,
  useSellerListing,
  type SellerPhoto,
} from "@/services/seller";
import { isPropertyNotFound } from "@/services/catalog";
import { listingContactIssue } from "@/services/listing-contact";
const PropertyMap = lazy(() => import("@/components/marketplace/map"));
const basic = z.object({
  title: z.string().min(8, "Add a descriptive title of at least 8 characters."),
  description: z.string().min(20, "Add a description of at least 20 characters."),
});
const pricing = z.object({ area: z.number().positive(), pricePerUnit: z.number().positive() });
const declarations = [
  "I own this land or am legally authorized to advertise it.",
  "The information provided is accurate to the best of my knowledge.",
  "I understand that Propown does not certify legal ownership.",
  "I agree to update the listing when it is sold or unavailable.",
];
export function SellPage({ editId }: { editId?: string }) {
  const s = useMarketplace();
  const user = usePhoneUser();
  const account = useAccount();
  const listing = useSellerListing(user, editId);
  const demo = s.properties.find((p) => p.id === editId && p.owner === s.session?.id);
  const existing = isDemoMode ? demo : listing.data;
  if (editId && !existing) {
    if (!isDemoMode && listing.isPending)
      return (
        <main className="page-main container" role="status">
          Loading your listing…
        </main>
      );
    return (
      <main className="page-main container">
        <Empty
          title={
            isDemoMode || isPropertyNotFound(listing.error)
              ? "Listing unavailable"
              : "Listing could not be loaded"
          }
          description={
            isDemoMode || isPropertyNotFound(listing.error)
              ? "This listing does not exist or does not belong to your account."
              : apiError(listing.error, "Try again in a moment.")
          }
        >
          <Button asChild variant="outline">
            <Link to="/my-listings">Back to My Listings</Link>
          </Button>
        </Empty>
      </main>
    );
  }
  const storedPhotos =
    listing.data?.photos ??
    (demo?.photos ?? []).map((url, index) => ({
      id: `existing-${index}`,
      url,
      name: `Property photograph ${index + 1}`,
    }));
  return (
    <ListingForm
      key={`${s.session?.id ?? user?.uid ?? "guest"}-${editId ?? "new"}`}
      existing={existing}
      profile={account.data}
      initialBoundary={
        isDemoMode && demo ? propertyService.boundary(demo.id) : (listing.data?.boundary ?? null)
      }
      initialPhotos={storedPhotos}
      initialCenter={listing.data?.exact_location ?? existing?.approximate}
    />
  );
}
function ListingForm({
  existing,
  profile,
  initialBoundary,
  initialPhotos,
  initialCenter,
}: {
  existing: Omit<Property, "owner" | "photos"> | undefined;
  profile: Pick<Profile, "unit" | "state" | "district"> | undefined;
  initialBoundary: Boundary | null;
  initialPhotos: SellerPhoto[];
  initialCenter: [number, number] | undefined;
}) {
  const s = useMarketplace();
  const user = usePhoneUser();
  const queryClient = useQueryClient();
  const editId = existing?.id;
  const [createId] = useState(() => crypto.randomUUID());
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState({
    title: existing?.title ?? "",
    category: existing?.category ?? "Residential",
    description: existing?.description ?? "",
    road: existing?.road ?? "",
    area: existing?.area ?? 20,
    pricePerUnit: existing?.pricePerUnit ?? 100000,
    unit: existing?.unit ?? profile?.unit ?? ("Dismil" as Unit),
    state: existing?.state ?? profile?.state ?? locationParts(s.location).state,
    district: existing?.district ?? profile?.district ?? locationParts(s.location).district,
    locality: existing?.locality ?? "",
    features: existing?.features.join(", ") ?? "",
  });
  const [checks, setChecks] = useState<boolean[]>([false, false, false, false]);
  const contactIssue = useMemo(() => listingContactIssue(draft), [draft]);
  const [boundary, setBoundary] = useState<Boundary | null>(initialBoundary);
  const onBoundary = useCallback((b: Boundary | null) => setBoundary(b), []);
  const [photos, setPhotos] = useState<SellerPhoto[]>(initialPhotos);
  const [locationConfirmed, setLocationConfirmed] = useState(false);
  const [approximate, setApproximate] = useState<[number, number]>(
    initialCenter ?? stateCenter(draft.state),
  );
  const onCenterChange = useCallback((center: [number, number]) => {
    setApproximate(center);
    setLocationConfirmed(false);
  }, []);
  const [publishing, setPublishing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const titles = [
    "Property info",
    "Area & pricing",
    "Location",
    "Photographs",
    "Declaration",
    "Review",
  ];
  function set<K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }
  function next() {
    if (contactIssue?.step === step) return;
    if (step === 0) {
      const v = basic.safeParse(draft);
      if (!v.success) {
        toast.error(v.error.issues[0]?.message ?? "Check your property information.");
        return;
      }
    }
    if (step === 1 && !pricing.safeParse(draft).success) {
      toast.error("Area and asking price must be greater than zero.");
      return;
    }
    if (
      step === 2 &&
      (!draft.state || !draft.district.trim() || !draft.locality || !locationConfirmed)
    ) {
      toast.error(
        "Select a state and district, enter a locality and confirm the approximate location.",
      );
      return;
    }
    if (step === 4 && !checks.every(Boolean)) {
      toast.error("All four ownership declarations are required.");
      return;
    }
    setStep(Math.min(5, step + 1));
  }
  async function upload(files: FileList | null) {
    if (!files || uploading || saving) return;
    const remaining = isDemoMode ? files.length : 5 - photos.length;
    if (files.length > remaining) toast.info("A listing can include up to five photographs.");
    setUploading(true);
    const additions: SellerPhoto[] = [];
    for (const file of Array.from(files).slice(0, remaining)) {
      if (
        !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        file.size > 5 * 1024 * 1024
      ) {
        toast.error(`${file.name}: use JPG, PNG or WebP under 5 MB.`);
        continue;
      }
      try {
        const url = await imagePreview(file);
        additions.push({ id: crypto.randomUUID(), file, url, name: file.name });
      } catch {
        toast.error(`Could not read ${file.name}. Choose the photograph again.`);
      }
    }
    setPhotos((p) => [...p, ...additions]);
    setUploading(false);
  }
  async function save(status: "Draft" | "Available") {
    if (saving || uploading) return;
    if (contactIssue) {
      setPublishing(false);
      setStep(contactIssue.step);
      return;
    }
    setSaving(true);
    try {
      const property: Omit<Property, "id" | "owner" | "published" | "confirmed" | "distance"> = {
        ...draft,
        features: draft.features
          .split(",")
          .map((f) => f.trim())
          .filter(Boolean),
        status,
        approximate,
        photos: photos.map((p) => p.url),
      };
      if (isDemoMode) {
        propertyService.publish(property, editId, {
          boundary,
          declarationsAccepted: checks.every(Boolean),
          locationConfirmed,
        });
      } else {
        if (!user) throw new Error("Sign in again to save your listing.");
        const id = editId ?? createId;
        const { approximate: exactLocation, photos: _photos, ...fields } = property;
        await saveSellerListing(
          user,
          id,
          {
            ...fields,
            boundary,
            exact_location: exactLocation,
            declarations_accepted: checks.every(Boolean),
            location_confirmed: locationConfirmed,
          },
          photos,
          Boolean(editId),
        );
        await refreshListings(queryClient, user, id);
      }
      setPublishing(false);
      toast.success(
        isDemoMode
          ? status === "Draft"
            ? "Demo draft saved"
            : "Property published in demonstration mode"
          : status === "Draft"
            ? "Draft saved"
            : "Property published",
      );
      void navigate({ to: "/my-listings" });
    } catch (error) {
      toast.error(apiError(error, "Your listing could not be saved."));
    } finally {
      setSaving(false);
    }
  }
  return (
    <main className="page-main container">
      <div className="form-shell">
        <div className="page-heading">
          <div>
            <div className="eyebrow">Connect with buyers directly</div>
            <h1>{editId ? "Edit your listing." : "List your land."}</h1>
            <p className="subtitle">Clear details make for better connections.</p>
          </div>
          <span className="badge">Step {step + 1} of 6</span>
        </div>
        {!isDemoMode &&
        existing &&
        !["Draft", "Available", "Inactive"].includes(existing.status) ? (
          <Empty title="Listing unavailable" description="This listing can no longer be edited.">
            <Button asChild variant="outline">
              <Link to="/my-listings">Back to My Listings</Link>
            </Button>
          </Empty>
        ) : (
          <>
            <div className="stepper">
              {titles.map((t, i) => (
                <div className={`step ${i === step ? "current" : ""}`} key={t}>
                  <span className="step-number">{i < step ? <Check size={12} /> : i + 1}</span>
                  {t}
                </div>
              ))}
            </div>
            <div className="panel">
              <h3>{titles[step]}</h3>
              {contactIssue?.step === step && (
                <p className="form-error mt-3" role="alert">
                  {contactIssue.message}
                </p>
              )}
              {step === 0 && (
                <>
                  <div className="form-field">
                    <label htmlFor="listing-title">Property title</label>
                    <input
                      id="listing-title"
                      maxLength={160}
                      value={draft.title}
                      onChange={(e) => set("title", e.target.value)}
                      placeholder="Residential plot in Ramgarh"
                    />
                  </div>
                  <div className="field-grid">
                    <div className="form-field">
                      <label htmlFor="listing-category">Land category</label>
                      <select
                        id="listing-category"
                        value={draft.category}
                        onChange={(e) => set("category", e.target.value)}
                      >
                        {categories.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-field">
                      <label htmlFor="listing-road">Road accessibility</label>
                      <input
                        id="listing-road"
                        maxLength={160}
                        value={draft.road}
                        onChange={(e) => set("road", e.target.value)}
                        placeholder="20 ft approach road"
                      />
                    </div>
                  </div>
                  <div className="form-field">
                    <label htmlFor="listing-description">Property description</label>
                    <textarea
                      id="listing-description"
                      maxLength={4000}
                      value={draft.description}
                      onChange={(e) => set("description", e.target.value)}
                    />
                  </div>
                  <label htmlFor="listing-features">Additional features, separated by commas</label>
                  <input
                    id="listing-features"
                    value={draft.features}
                    onChange={(e) => set("features", e.target.value)}
                    placeholder="Electricity nearby, level terrain"
                  />
                </>
              )}
              {step === 1 && (
                <>
                  <div className="form-field">
                    <label htmlFor="listing-unit">Measurement unit</label>
                    <select
                      id="listing-unit"
                      value={draft.unit}
                      onChange={(e) => {
                        const u = units.find((u) => u === e.target.value);
                        if (u) set("unit", u);
                      }}
                    >
                      {units.map((u) => (
                        <option key={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field-grid">
                    <div className="form-field">
                      <label htmlFor="listing-area">Total land area</label>
                      <input
                        id="listing-area"
                        type="number"
                        min="0.01"
                        step="any"
                        value={draft.area}
                        onChange={(e) => set("area", Number(e.target.value))}
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor="listing-price">Asking price per {draft.unit} (₹)</label>
                      <input
                        id="listing-price"
                        type="number"
                        min="1"
                        value={draft.pricePerUnit}
                        onChange={(e) => set("pricePerUnit", Number(e.target.value))}
                      />
                    </div>
                  </div>
                  <div className="notice">
                    <span>
                      Total asking price:{" "}
                      <strong>{currency(draft.area * draft.pricePerUnit)}</strong>
                    </span>
                  </div>
                  <p className="subtitle text-xs">
                    Katha and Bigha conversions depend on the region. No universal conversion is
                    applied.
                  </p>
                </>
              )}
              {step === 2 && (
                <>
                  <div className="field-grid">
                    <LocationFields
                      id="listing"
                      state={draft.state}
                      district={draft.district}
                      onChange={(state, district) => {
                        setDraft((d) => ({ ...d, state, district }));
                        setApproximate(stateCenter(state));
                        setBoundary(null);
                        setLocationConfirmed(false);
                      }}
                    />
                    <div className="form-field">
                      <label htmlFor="listing-locality">Locality</label>
                      <input
                        id="listing-locality"
                        maxLength={120}
                        value={draft.locality}
                        onChange={(e) => set("locality", e.target.value)}
                      />
                    </div>
                  </div>
                  <ClientOnly fallback={<div className="map-container" />}>
                    <Suspense fallback={<div className="map-container" />}>
                      <PropertyMap
                        key={`${draft.state}-${draft.district}`}
                        editable
                        center={approximate}
                        zoom={existing ? 14 : 7}
                        boundary={boundary}
                        exactCenter={!isDemoMode}
                        onCenterChange={onCenterChange}
                        onBoundary={onBoundary}
                      />
                    </Suspense>
                  </ClientOnly>
                  <p className="subtitle text-xs">
                    {!isDemoMode && "Move the map to position the private marker. "}
                    The polygon is an estimate and should be checked against survey records.{" "}
                    {boundary
                      ? `${boundary.coordinates[0]?.length ?? 0} boundary points selected.`
                      : "No boundary drawn."}{" "}
                    Exact boundaries are not added to public listing data.
                  </p>
                  <label className="filter-check">
                    <input
                      type="checkbox"
                      checked={locationConfirmed}
                      onChange={(e) => setLocationConfirmed(e.target.checked)}
                    />
                    {isDemoMode
                      ? "I confirm this approximate location."
                      : "I confirm the private location selected on the map."}
                  </label>
                </>
              )}
              {step === 3 && (
                <>
                  <label
                    className="upload-zone"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      void upload(e.dataTransfer.files);
                    }}
                  >
                    <ImagePlus />
                    <p>Add your property photographs</p>
                    <span className="text-xs text-muted-foreground">
                      JPG, PNG or WebP · maximum 5 MB each
                      {!isDemoMode && " · up to five photographs"}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      className="hidden"
                      onChange={(e) => void upload(e.target.files)}
                    />
                  </label>
                  <div className="upload-previews">
                    {photos.map((p, i) => (
                      <div key={p.id}>
                        <img src={p.url} alt={p.name} />
                        <div className="flex items-center justify-between mt-2">
                          <span className="text-[10px]">
                            {i === 0 ? "Cover photograph" : `Photo ${i + 1}`}
                          </span>
                          <div className="actions gap-0">
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Make cover"
                              onClick={() =>
                                setPhotos((photos) => [
                                  p,
                                  ...photos.filter((photo) => photo.id !== p.id),
                                ])
                              }
                            >
                              <Star />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Move photo earlier"
                              disabled={i === 0}
                              onClick={() =>
                                setPhotos((photos) => {
                                  const next = [...photos];
                                  const previous = next[i - 1];
                                  if (previous) {
                                    next[i - 1] = p;
                                    next[i] = previous;
                                  }
                                  return next;
                                })
                              }
                            >
                              <ArrowUp />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Remove photo"
                              onClick={() =>
                                setPhotos((p) => p.filter((x) => x.id !== photos[i]?.id))
                              }
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="notice mt-5">
                    Do not upload photographs containing contact details, QR codes or identifying
                    information. If no photos are added, the listing will use the standard
                    placeholder.
                  </p>
                </>
              )}
              {step === 4 && (
                <>
                  <SafetyNotice />
                  {declarations.map((d, i) => (
                    <label className="filter-check mt-5" key={d}>
                      <input
                        type="checkbox"
                        checked={checks[i] ?? false}
                        onChange={(e) =>
                          setChecks((prev) => prev.map((v, j) => (i === j ? e.target.checked : v)))
                        }
                      />
                      {d}
                    </label>
                  ))}
                </>
              )}
              {step === 5 && (
                <>
                  <h2 className="mb-4">{draft.title}</h2>
                  <div className="details-facts">
                    <div>
                      <small>Location</small>
                      <strong>
                        {draft.locality}, {draft.district}, {draft.state}
                      </strong>
                    </div>
                    <div>
                      <small>Land category</small>
                      <strong>{draft.category}</strong>
                    </div>
                    <div>
                      <small>Land area</small>
                      <strong>
                        {draft.area} {draft.unit}
                      </strong>
                    </div>
                    <div>
                      <small>Total asking price</small>
                      <strong>{currency(draft.area * draft.pricePerUnit)}</strong>
                    </div>
                  </div>
                  <p className="subtitle mb-6">{draft.description}</p>
                  <SafetyNotice />
                  <Button variant="link" className="mt-4" onClick={() => setStep(0)}>
                    Edit Information
                  </Button>
                </>
              )}
              <div className="form-actions">
                <Button variant="outline" disabled={step === 0} onClick={() => setStep(step - 1)}>
                  <ArrowLeft />
                  Previous
                </Button>
                <div className="actions">
                  {(isDemoMode || !existing || existing.status === "Draft") && (
                    <Button
                      variant="ghost"
                      disabled={saving || uploading}
                      onClick={() => void save("Draft")}
                    >
                      Save Draft
                    </Button>
                  )}
                  {step < 5 ? (
                    <Button
                      disabled={saving || uploading || contactIssue?.step === step}
                      onClick={next}
                    >
                      Next Step <ArrowRight />
                    </Button>
                  ) : (
                    <Button disabled={saving || uploading} onClick={() => setPublishing(true)}>
                      Publish Property <ArrowRight />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
      {publishing && (
        <Dialog title="Publish your property?" onClose={() => setPublishing(false)}>
          <p>
            Your listing will appear in {isDemoMode ? "demonstration" : "public"} search results.
            Propown relies on your ownership declaration.
          </p>
          <div className="actions">
            <Button variant="outline" disabled={saving} onClick={() => setPublishing(false)}>
              Cancel
            </Button>
            <Button
              disabled={saving}
              onClick={() => {
                if (!checks.every(Boolean)) {
                  toast.error("Complete all ownership declarations.");
                  return;
                }
                void save("Available");
              }}
            >
              Confirm Publish
            </Button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
