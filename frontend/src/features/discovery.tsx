import { ClientOnly, Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  ChevronRight,
  Compass,
  Grid2X2,
  LayoutList,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Wallet,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { LocationFields } from "@/components/marketplace/location-fields";
import {
  districtsFor,
  locationLabel,
  locationParts,
  locationSuggestions,
  searchOrigin,
  states,
} from "@/services/locations";
import {
  Empty,
  PropertyCard,
  PhotoPlaceholder,
  PropertyPhoto,
  SafetyNotice,
  Dialog,
  act,
} from "@/components/marketplace/shared";
import { preferencesService, requestService, savedService, useMarketplace } from "@/services/store";
import {
  isPropertyNotFound,
  useCatalog,
  useCatalogDistricts,
  useCatalogProperty,
} from "@/services/catalog";
import { useAccount } from "@/services/accounts";
import {
  rangeError,
  rangeGroups,
  readRangeValue,
  type BuyRanges,
  type BuySearch,
  type RangeField,
} from "@/services/catalog-filters";
import { isDemoMode } from "@/services/mode";
import { categories, commission, convertArea, currency, discover, units } from "@/services/rules";
import { toast } from "sonner";
import { ReportCase } from "./report-case";
import { PropertyInterestAction } from "./interest";
import type { Coordinates, Unit } from "@/services/types";
declare module "@tanstack/react-router" {
  interface HistoryState {
    propownSearchOrigin?: Coordinates;
  }
}
const CatalogMap = lazy(() => import("@/components/marketplace/catalog-map"));
function detectLocation(onLocation: (location: Coordinates) => void) {
  if (!navigator.geolocation) {
    toast.error("Location detection is unavailable. Choose a location manually.");
    return;
  }
  navigator.geolocation.getCurrentPosition(
    ({ coords }) =>
      onLocation([
        Math.round(coords.latitude * 100) / 100,
        Math.round(coords.longitude * 100) / 100,
      ]),
    () => toast.info("You can still browse by choosing a city manually."),
    { timeout: 10000 },
  );
}
function CatalogStatus({ error, retry }: { error?: boolean; retry: () => void }) {
  return error ? (
    <Empty
      title="Listings could not be loaded"
      description="Try again to reconnect to the catalog."
    >
      <Button variant="outline" onClick={retry}>
        Try again
      </Button>
    </Empty>
  ) : (
    <p className="py-6 text-sm text-muted-foreground" role="status">
      Loading listings…
    </p>
  );
}

export function HomePage() {
  const s = useMarketplace();
  const [location, setLocation] = useState(s.location);
  const [region, setRegion] = useState<{ state: string; district: string }>();
  const [category, setCategory] = useState("");
  useEffect(() => setLocation(s.location), [s.location]);
  const navigate = useNavigate();
  const catalog = useCatalog({ category, limit: 3 });
  const properties = isDemoMode
    ? discover(s.properties, { category }).slice(0, 3)
    : (catalog.data?.pages[0]?.items ?? []);
  const catalogUnavailable = !isDemoMode && (catalog.isPending || catalog.isError);
  return (
    <>
      <section className="home-intro container">
        <div className="eyebrow">
          <span className="inline-block h-px w-6 bg-primary" />
          Your land. Your deal. No middlemen.
          <span className="inline-block h-px w-6 bg-primary" />
        </div>
        <h1>
          Buy and Sell Land.
          <br />
          <span>Directly.</span>
        </h1>
        <p>
          Discover the right land, connect with owners, and take the next step.{" "}
          <br className="hidden md:block" />
          No traditional brokers. Just possibilities.
        </p>
        <form
          className="search-panel"
          onSubmit={(e) => {
            e.preventDefault();
            preferencesService.setLocation(location);
            void navigate({
              to: "/buy",
              search: region?.state
                ? { state: region.state, district: region.district.trim(), category }
                : { location: location.trim(), category },
            });
          }}
        >
          <MapPin size={23} className="text-primary" />
          <div className="search-field">
            <label htmlFor="home-location">Where are you looking?</label>
            <input
              id="home-location"
              list="location-options"
              value={location}
              onChange={(e) => {
                setRegion(undefined);
                setLocation(e.target.value);
              }}
              placeholder="City, district or locality"
            />
            <datalist id="location-options">
              {locationSuggestions.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </datalist>
          </div>
          <span className="search-divider" />
          <div className="search-field category-field">
            <label htmlFor="home-category">Land type</label>
            <select
              id="home-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All land types</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <Button type="submit" size="lg">
            <Search />
            Find Land
          </Button>
        </form>
        <div className="field-grid home-location-fields">
          <LocationFields
            id="home"
            {...(region ?? locationParts(location))}
            optional
            onChange={(state, district) => {
              setRegion({ state, district });
              setLocation(locationLabel(state, district));
            }}
          />
        </div>
        <div className="location-option">
          <Button
            variant="link"
            size="sm"
            onClick={() =>
              detectLocation((origin) => {
                void navigate({
                  to: "/buy",
                  search: { category, sort: "nearest" },
                  state: { propownSearchOrigin: origin },
                });
              })
            }
          >
            <LocateFixed />
            Detect My Location
          </Button>
          <span>or</span>
          <Link to="/buy">
            Browse without sharing location <ArrowRight className="inline size-3" />
          </Link>
        </div>
        <div className="trust-line">
          <span>
            <ShieldCheck />
            Direct owner connections
          </span>
          <span>
            <Wallet />
            Only 0.05% commission
          </span>
          <span>
            <BadgeCheck />
            Private until you’re ready
          </span>
        </div>
      </section>
      <section className="home-listings container">
        <div className="section-heading">
          <div>
            <h2>A little land. A lot of possibility.</h2>
            <p className="subtitle">Explore recent listings. Find land anywhere in India.</p>
          </div>
          <Button variant="link" size="sm" asChild>
            <Link to="/buy">
              View all properties <ArrowUpRight />
            </Link>
          </Button>
        </div>
        <div className="category-tabs">
          {["All Land", ...categories.slice(0, 4)].map((c) => (
            <Button
              key={c}
              variant={category === (c === "All Land" ? "" : c) ? "categoryActive" : "category"}
              onClick={() => setCategory(c === "All Land" ? "" : c)}
            >
              {c === "All Land" ? <Grid2X2 /> : c === "Agricultural" ? <Compass /> : <MapPin />}
              {c}
            </Button>
          ))}
        </div>
        <div className="property-grid">
          {properties.map((p) => (
            <PropertyCard key={p.id} property={p} />
          ))}
        </div>
        {catalogUnavailable ? (
          <CatalogStatus error={catalog.isError} retry={() => void catalog.refetch()} />
        ) : (
          properties.length === 0 && (
            <Empty
              title="No listings in this category"
              description="Explore another category to discover available land."
            />
          )
        )}
      </section>
      <section className="commission-band">
        <div className="container commission-inner">
          <div className="commission-icon">
            <ShieldCheck />
          </div>
          <div className="commission-copy">
            <h2>A fair fee. A direct connection.</h2>
            <p>Pay only when both sides agree. No hidden charges. No traditional broker fees.</p>
          </div>
          <div>
            <div className="commission-number">
              0.05<span className="text-2xl">%</span>
            </div>
            <p className="text-[10px] text-muted-foreground">of agreed value, per party</p>
          </div>
          <Button variant="outline" asChild>
            <Link to="/commission">
              See how it works <ArrowRight />
            </Link>
          </Button>
        </div>
      </section>
      <section className="home-bottom container">
        <div className="section-heading">
          <div>
            <h2>A clearer path to your next purchase.</h2>
            <p className="subtitle">Make an informed decision, wherever you find your land.</p>
          </div>
        </div>
        <div className="buyer-guidance-grid">
          <div>
            <ShieldCheck className="text-primary mb-3" />
            <h3>Check before you commit</h3>
            <p className="subtitle text-xs mt-2">
              Verify title documents, land-use permissions and road access with a qualified local
              professional.
            </p>
            <Button variant="link" className="px-0 mt-2" asChild>
              <Link to="/safety">
                Buying safely <ArrowUpRight />
              </Link>
            </Button>
          </div>
          <div>
            <Wallet className="text-primary mb-3" />
            <h3>Know your total cost</h3>
            <p className="subtitle text-xs mt-2">
              Plan for the agreed price, state-specific stamp duty, registration charges and each
              party’s 0.05% commission.
            </p>
            <Button variant="link" className="px-0 mt-2" asChild>
              <Link to="/commission">
                Calculate commission <ArrowUpRight />
              </Link>
            </Button>
          </div>
          <div>
            <MapPin className="text-primary mb-3" />
            <h3>Inspect the land in person</h3>
            <p className="subtitle text-xs mt-2">
              Check boundaries, access and local records. Public maps show approximate locations,
              not surveyed boundaries.
            </p>
            <Button variant="link" className="px-0 mt-2" asChild>
              <Link to="/how-it-works">
                The buying process <ArrowUpRight />
              </Link>
            </Button>
          </div>
        </div>
        {
          <div className="flex flex-wrap items-center justify-between gap-5 mt-10">
            <div>
              <h3>Have land to sell?</h3>
              <p className="subtitle text-xs">
                List your land and connect directly with interested buyers.
              </p>
            </div>
            <Button asChild>
              <Link to="/sell">
                Sell Land <ArrowRight />
              </Link>
            </Button>
          </div>
        }
      </section>
    </>
  );
}
function BuyRangeFields({
  search,
  unit,
  apply,
}: {
  search: BuySearch;
  unit: Unit;
  apply: (ranges: BuyRanges) => void;
}) {
  const [draft, setDraft] = useState<Partial<Record<RangeField, string>>>({});
  const [error, setError] = useState("");
  const value = (field: RangeField) => draft[field] ?? String(search[field] ?? "");
  const headings = ["Total budget (₹)", `Land area (${unit})`, `Price per ${unit} (₹)`];
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const ranges: BuyRanges = {};
        for (const group of rangeGroups) {
          for (const field of [group.min, group.max]) {
            const raw = value(field).trim();
            ranges[field] = readRangeValue(raw);
            if (raw && ranges[field] === undefined) {
              setError(
                `Enter a valid number for ${field === group.min ? "minimum" : "maximum"} ${group.label}.`,
              );
              return;
            }
          }
        }
        const invalid = rangeError(ranges);
        setError(invalid);
        if (!invalid) apply(ranges);
      }}
    >
      {rangeGroups.map((group, index) => (
        <div className="filter-group" key={group.min}>
          <h3>{headings[index]}</h3>
          <div className="filter-row">
            {(
              [
                ["Minimum", "Min", group.min],
                ["Maximum", "Max", group.max],
              ] as const
            ).map(([label, placeholder, field]) => (
              <input
                key={field}
                aria-label={`${label} ${group.label}`}
                inputMode="decimal"
                placeholder={placeholder}
                maxLength={40}
                value={value(field)}
                onChange={(event) => {
                  setError("");
                  const raw = event.target.value;
                  setDraft((previous) => ({ ...previous, [field]: raw }));
                }}
              />
            ))}
          </div>
        </div>
      ))}
      {(error || rangeError(search)) && (
        <p role="alert" className="form-error mb-3">
          {error || rangeError(search)}
        </p>
      )}
      <Button type="submit" size="sm" className="w-full">
        Apply Price & Area Filters
      </Button>
    </form>
  );
}

export function BuyPage({ search }: { search: BuySearch }) {
  const s = useMarketplace();
  const account = useAccount();
  const navigate = useNavigate();
  const [filters, setFilters] = useState(false);
  const [view, setView] = useState("grid");
  const [locationInput, setLocationInput] = useState(search.location ?? "");
  const [clearRevision, setClearRevision] = useState(0);
  const detected = useLocation({ select: (location) => location.state.propownSearchOrigin });
  useEffect(() => setLocationInput(search.location ?? ""), [search.location]);
  const selectedState =
    states.find((state) => state.toLowerCase() === search.state?.toLowerCase()) ??
    search.state ??
    "";
  const selectedDistrict = search.district ?? "";
  const nearbyOrigin = search.location || search.state || search.district ? undefined : detected;
  const unit = search.unit ?? account.data?.unit ?? s.unit;
  const invalidRange = rangeError(search);
  const rangeKey = JSON.stringify([
    clearRevision,
    unit,
    ...rangeGroups.flatMap(({ min, max }) => [search[min], search[max]]),
  ]);
  const catalog = useCatalog(
    { ...search, unit, ...(nearbyOrigin && { origin: nearbyOrigin }) },
    !invalidRange,
  );
  const publishedDistricts = useCatalogDistricts(selectedState).data ?? [];
  const districtNames = new Map(
    [
      ...districtsFor(selectedState),
      ...publishedDistricts,
      ...(isDemoMode
        ? s.properties
            .filter((p) => p.state === selectedState && p.status === "Available")
            .map((p) => p.district)
        : []),
      ...(selectedDistrict ? [selectedDistrict] : []),
    ].map((name) => [name.toLowerCase(), name]),
  );
  const firstPage = catalog.data?.pages[0];
  const origin = isDemoMode
    ? (nearbyOrigin ??
      searchOrigin(s.properties, selectedState, selectedDistrict, search.location ?? ""))
    : (firstPage?.origin ?? nearbyOrigin);
  const results = invalidRange
    ? []
    : isDemoMode
      ? discover(s.properties, { ...search, unit, ...(origin && { origin }) })
      : (catalog.data?.pages.flatMap((page) => page.items) ?? []);
  const total = invalidRange ? undefined : isDemoMode ? results.length : firstPage?.total;
  const catalogUnavailable = !isDemoMode && !firstPage && (catalog.isPending || catalog.isError);
  const mapCenter = origin ?? results[0]?.approximate ?? [23.6, 85.5];
  const update = (changes: BuySearch, currentOrigin: Coordinates | null = nearbyOrigin ?? null) => {
    void navigate({
      to: "/buy",
      search: (previous) => ({ ...previous, ...changes }),
      state: currentOrigin ? { propownSearchOrigin: currentOrigin } : {},
      replace: true,
      resetScroll: false,
    });
  };
  function clearFilters() {
    setLocationInput("");
    setClearRevision((revision) => revision + 1);
    void navigate({ to: "/buy", search: {}, state: {}, replace: true, resetScroll: false });
  }
  return (
    <main className="page-main">
      <div className="container">
        <div className="page-heading">
          <div>
            <div className="eyebrow">Your next chapter starts here</div>
            <h1>Explore land.</h1>
            <p className="subtitle">Direct connections. Clear prices. Land that fits your plans.</p>
          </div>
        </div>
        <form
          className="search-panel discovery-search"
          onSubmit={(e) => {
            e.preventDefault();
            const location = locationInput.trim();
            if (location) preferencesService.setLocation(location);
            update(
              {
                location,
                ...(!location && !search.state && !search.district ? { radius: undefined } : {}),
              },
              null,
            );
          }}
        >
          <MapPin className="text-primary" />
          <div className="search-field">
            <label htmlFor="buy-location">Search location</label>
            <input
              id="buy-location"
              list="buy-location-options"
              maxLength={160}
              placeholder="City, district or locality"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
            />
            <datalist id="buy-location-options">
              {locationSuggestions.map((location) => (
                <option key={location}>{location}</option>
              ))}
            </datalist>
          </div>
          <Button
            variant="ghost"
            size="icon"
            title="Detect current location"
            type="button"
            onClick={() =>
              detectLocation((position) => {
                setLocationInput("");
                update({ location: "", state: "", district: "", sort: "nearest" }, position);
              })
            }
          >
            <LocateFixed />
          </Button>
          <Button type="submit">
            <Search />
            Search
          </Button>
        </form>
        <div className="discovery-layout">
          <aside className={`filter-sidebar ${filters ? "open" : ""}`}>
            <div className="flex items-center justify-between mb-5">
              <h3>Filters</h3>
              <Button variant="link" size="sm" onClick={clearFilters}>
                Clear all
              </Button>
            </div>
            <div className="filter-group">
              <h3>Location</h3>
              <label htmlFor="filter-state">State / Union territory</label>
              <select
                id="filter-state"
                aria-label="Filter state"
                value={selectedState}
                onChange={(e) =>
                  update(
                    {
                      state: e.target.value,
                      district: "",
                      ...(!e.target.value && !search.location ? { radius: undefined } : {}),
                    },
                    null,
                  )
                }
              >
                <option value="">All states & union territories</option>
                {states.map((state) => (
                  <option key={state}>{state}</option>
                ))}
              </select>
              <label className="mt-3" htmlFor="filter-district">
                District
              </label>
              <select
                id="filter-district"
                aria-label="Filter district"
                value={selectedDistrict}
                disabled={!selectedState && !selectedDistrict}
                onChange={(e) =>
                  update(
                    {
                      state: selectedState,
                      district: e.target.value,
                      ...(!selectedState && !e.target.value && !search.location
                        ? { radius: undefined }
                        : {}),
                    },
                    null,
                  )
                }
              >
                <option value="">All districts</option>
                {[...districtNames.values()]
                  .sort((a, b) => a.localeCompare(b))
                  .map((l) => (
                    <option key={l}>{l}</option>
                  ))}
              </select>
              <label className="mt-3" htmlFor="search-radius">
                Search radius
              </label>
              <select
                id="search-radius"
                disabled={!origin && !search.radius}
                value={search.radius ?? 0}
                onChange={(e) => update({ radius: Number(e.target.value) || undefined })}
              >
                <option value={0}>Any distance</option>
                {[...new Set([5, 10, 25, 50, 100, ...(search.radius ? [search.radius] : [])])]
                  .sort((a, b) => a - b)
                  .map((r) => (
                    <option key={r} value={r}>
                      Within {r} km
                    </option>
                  ))}
              </select>
              {!origin && !search.radius && (
                <p className="subtitle mt-2 text-xs">
                  Search for a place or use your current location to set a radius.
                </p>
              )}
            </div>
            <div className="filter-group">
              <label htmlFor="filter-category">Land category</label>
              <select
                id="filter-category"
                value={
                  categories.find(
                    (category) => category.toLowerCase() === search.category?.toLowerCase(),
                  ) ??
                  search.category ??
                  ""
                }
                onChange={(event) => update({ category: event.target.value })}
              >
                <option value="">All categories</option>
                {categories.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </select>
            </div>
            <div className="filter-group">
              <label htmlFor="filter-unit">Measurement unit</label>
              <select
                id="filter-unit"
                value={unit}
                onChange={(event) => {
                  const selected = units.find((value) => value === event.target.value);
                  if (selected)
                    update({
                      unit: selected,
                      minArea: undefined,
                      maxArea: undefined,
                      minPerUnit: undefined,
                      maxPerUnit: undefined,
                    });
                }}
              >
                {units.map((unit) => (
                  <option key={unit}>{unit}</option>
                ))}
              </select>
              {(unit === "Katha" || unit === "Bigha") && (
                <p className="subtitle mt-2 text-xs">
                  Area and unit-price filters match listings in {unit}.
                </p>
              )}
            </div>
            <BuyRangeFields
              key={rangeKey}
              search={search}
              unit={unit}
              apply={(ranges) => update({ ...ranges, unit })}
            />
          </aside>
          <div className="min-w-0">
            <div className="discovery-toolbar">
              <span className="text-xs text-muted-foreground">
                {total !== undefined && (
                  <>
                    <strong className="text-foreground">{total}</strong> available properties
                  </>
                )}
                {total !== undefined && search.radius && origin
                  ? ` within ${search.radius} km of ${search.location || [selectedDistrict, selectedState].filter(Boolean).join(", ") || "your detected location"}`
                  : total !== undefined && (search.location || selectedState || selectedDistrict)
                    ? ` matching ${[search.location, selectedDistrict, selectedState].filter(Boolean).join(", ")}`
                    : ""}
              </span>
              <div className="flex gap-2 items-center">
                <Button
                  variant="outline"
                  size="sm"
                  className="mobile-filter"
                  onClick={() => setFilters(!filters)}
                >
                  <SlidersHorizontal />
                  Filters
                </Button>
                <select
                  aria-label="Sort properties"
                  value={search.sort ?? "recent"}
                  onChange={(e) => update({ sort: e.target.value })}
                >
                  <option value="recent">Recently listed</option>
                  <option value="nearest" disabled={!origin}>
                    Nearest first
                  </option>
                  <option value="price-asc">Price: low to high</option>
                  <option value="price-desc">Price: high to low</option>
                  <option value="area-asc">Area: low to high</option>
                  <option value="area-desc">Area: high to low</option>
                </select>
                <div className="view-controls">
                  {[
                    { id: "grid", icon: Grid2X2 },
                    { id: "list", icon: LayoutList },
                    { id: "map", icon: MapIcon },
                  ].map((v) => (
                    <Button
                      key={v.id}
                      variant={view === v.id ? "secondary" : "ghost"}
                      size="icon"
                      title={`${v.id} view`}
                      aria-label={`${v.id} view`}
                      aria-pressed={view === v.id}
                      onClick={() => setView(v.id)}
                    >
                      <v.icon />
                    </Button>
                  ))}
                </div>
              </div>
            </div>
            {view === "map" && (
              <div className="mb-6">
                <ClientOnly fallback={<div className="map-container" />}>
                  <Suspense fallback={<div className="map-container" />}>
                    <CatalogMap
                      center={mapCenter}
                      areas={results.map((p) => ({
                        id: p.id,
                        center: p.approximate,
                        label: p.title,
                      }))}
                    />
                  </Suspense>
                </ClientOnly>
                <p className="text-xs text-muted-foreground mt-2">
                  Approximate locations only. Exact boundaries are private.
                </p>
              </div>
            )}
            <div className={`property-grid ${view === "list" ? "list-view" : ""}`}>
              {results.map((p) => (
                <PropertyCard key={p.id} property={p} unit={unit} />
              ))}
            </div>
            {invalidRange ? (
              <p className="text-sm text-muted-foreground">
                Correct the price or area range to see matches.
              </p>
            ) : catalogUnavailable ? (
              <CatalogStatus error={catalog.isError} retry={() => void catalog.refetch()} />
            ) : (
              results.length === 0 && (
                <Empty
                  title="No land matches these filters"
                  description="Try a different location, budget or category."
                >
                  <Button variant="outline" onClick={clearFilters}>
                    Clear filters
                  </Button>
                </Empty>
              )
            )}
            {!isDemoMode && (catalog.hasNextPage || catalog.isFetchNextPageError) && (
              <div className="mt-6 text-center">
                <Button
                  variant="outline"
                  disabled={catalog.isFetchingNextPage}
                  onClick={() => void catalog.fetchNextPage()}
                >
                  {catalog.isFetchingNextPage
                    ? "Loading listings…"
                    : catalog.isFetchNextPageError
                      ? "Retry loading more"
                      : "Load more listings"}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
export function PropertyDetails({ id }: { id: string }) {
  const s = useMarketplace();
  const navigate = useNavigate();
  const [fullscreen, setFullscreen] = useState(false);
  const [report, setReport] = useState(false);
  const request = useCatalogProperty(id);
  const demoProperty = s.properties.find(
    (p) =>
      p.id === id &&
      (p.status === "Available" ||
        p.owner === s.session?.id ||
        s.deals.some(
          (d) => d.propertyId === id && (d.buyer === s.session?.id || d.seller === s.session?.id),
        )),
  );
  const p = isDemoMode ? demoProperty : request.data;
  if (!isDemoMode && !p && (request.isPending || !isPropertyNotFound(request.error)))
    return (
      <main className="container page-main">
        <CatalogStatus error={request.isError} retry={() => void request.refetch()} />
      </main>
    );
  if (!p)
    return (
      <main className="container page-main">
        <Empty
          title="Property not found"
          description="This listing is unavailable or the reference is incorrect."
        >
          <Button asChild>
            <Link to="/buy">Back to search</Link>
          </Button>
        </Empty>
      </main>
    );
  const area = convertArea(p.area, p.unit, s.unit);
  const sent = s.requests.some(
    (r) =>
      r.propertyId === id &&
      r.buyer === s.session?.id &&
      ["Pending", "Accepted"].includes(r.status),
  );
  function requireLogin(action: () => void) {
    if (!s.session) {
      void navigate({ to: "/login", search: { redirect: `/properties/${id}` } });
      return;
    }
    act(action);
  }
  return (
    <main className="page-main">
      <div className="container">
        <div className="breadcrumb">
          <Link to="/">Home</Link>
          <ChevronRight />
          <Link to="/buy">Buy Land</Link>
          <ChevronRight />
          <span>{p.title}</span>
        </div>
        <div className="page-heading">
          <div>
            <span className="badge mb-3">
              {p.category} · {p.status}
            </span>
            <h1>{p.title}</h1>
            <p className="subtitle flex items-center gap-2 text-xs">
              <MapPin size={14} />
              {p.locality}, {p.district}, {p.state} · REF PW-{p.id.padStart(4, "0")}
            </p>
          </div>
        </div>
        <div className="detail-layout">
          <div>
            <div className="detail-gallery">
              {p.photos?.[0] ? (
                <PropertyPhoto src={p.photos[0]} title={p.title} />
              ) : (
                <PhotoPlaceholder category={p.category} large />
              )}
              <Button
                variant="outline"
                className="gallery-expand"
                aria-label="Expand property photograph"
                onClick={() => setFullscreen(true)}
              >
                <MapIcon size={15} />
                Full screen
              </Button>
            </div>
            <section className="detail-section">
              <h3>About this land</h3>
              <p>{p.description}</p>
              <div className="details-facts">
                <div>
                  <small>Road accessibility</small>
                  <strong>{p.road}</strong>
                </div>
                <div>
                  <small>Listed on</small>
                  <strong>{p.published}</strong>
                </div>
                <div>
                  <small>Last availability confirmation</small>
                  <strong>{p.confirmed}</strong>
                </div>
                <div>
                  <small>Land category</small>
                  <strong>{p.category}</strong>
                </div>
              </div>
              <div className="actions">
                {p.features.map((f) => (
                  <span key={f} className="badge">
                    {f}
                  </span>
                ))}
              </div>
            </section>
            <section className="detail-section">
              <h3>Approximate location</h3>
              <p className="mb-4">
                Exact coordinates and land boundaries remain private until authorized contact
                unlocking.
              </p>
              <ClientOnly fallback={<div className="map-container" />}>
                <Suspense fallback={<div className="map-container" />}>
                  <CatalogMap center={p.approximate} />
                </Suspense>
              </ClientOnly>
              <Button variant="outline" size="sm" className="mt-3" asChild>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.approximate.join(","))}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Explore this area in Google Maps <ArrowUpRight />
                </a>
              </Button>
            </section>
            <div className="mt-5">
              <SafetyNotice />
            </div>
          </div>
          <aside className="stack">
            <div className="panel">
              <p className="text-xs text-muted-foreground">Total asking price</p>
              <div className="detail-price">{currency(p.area * p.pricePerUnit)}</div>
              <p className="text-xs text-muted-foreground">
                {currency(area ? (p.area * p.pricePerUnit) / area : p.pricePerUnit)} per{" "}
                {area ? s.unit : p.unit}
              </p>
              <div className="details-facts">
                <div>
                  <small>Land area</small>
                  <strong>
                    {area === null ? p.area : +area.toFixed(2)} {area === null ? p.unit : s.unit}
                  </strong>
                </div>
                <div>
                  <small>Preferred unit</small>
                  <select
                    aria-label="Details land unit"
                    value={s.unit}
                    onChange={(e) => {
                      const u = units.find((u) => u === e.target.value);
                      if (u) preferencesService.setUnit(u);
                    }}
                  >
                    {units.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </div>
              {area === null && (
                <p className="text-xs text-muted-foreground mb-4">
                  Regional conversion is not configured for {s.unit}; showing the original unit.
                </p>
              )}
              <div className="notice mb-5">
                <Wallet />
                <span>
                  Estimated fee:{" "}
                  <strong>{currency(commission(p.area * p.pricePerUnit))} per party</strong>.<br />
                  Final commission uses the mutually agreed price.
                </span>
              </div>
              {isDemoMode ? (
                <>
                  <Button
                    className="w-full"
                    disabled={
                      sent || p.status !== "Available" || demoProperty?.owner === s.session?.id
                    }
                    onClick={() => requireLogin(() => requestService.send(id))}
                  >
                    {sent ? "Request Sent" : "Send Interest Request"}
                    <ArrowRight />
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full mt-3"
                    onClick={() => requireLogin(() => savedService.toggle(id))}
                  >
                    {s.session && (s.saved[s.session.id] ?? []).includes(id)
                      ? "Remove from Saved"
                      : "Save Property"}
                  </Button>
                </>
              ) : (
                <PropertyInterestAction
                  key={id}
                  propertyId={id}
                  available={request.data?.interestOpen ?? false}
                />
              )}
            </div>
            <div className="panel">
              <h3>{isDemoMode ? "Seller #1024" : "Seller"}</h3>
              <span className="badge">Ownership self-declared</span>
              <p className="subtitle text-xs">
                {isDemoMode
                  ? "Identity and contact details remain private. Demo accounts have not completed real mobile verification."
                  : "Identity and contact details remain private."}
              </p>
              <Button variant="link" size="sm" className="mt-4" onClick={() => setReport(true)}>
                Report Listing
              </Button>
            </div>
            <Button variant="ghost" asChild>
              <Link to="/buy">Back to Search Results</Link>
            </Button>
          </aside>
        </div>
      </div>
      {fullscreen && (
        <div className="dialog-overlay" onClick={() => setFullscreen(false)}>
          <div className="fullscreen-placeholder relative">
            {p.photos?.[0] ? (
              <PropertyPhoto
                src={p.photos[0]}
                title={p.title}
                className="h-full w-full object-contain"
              />
            ) : (
              <PhotoPlaceholder category={p.category} large />
            )}
            <Button
              variant="outline"
              size="icon"
              className="absolute top-4 right-4"
              aria-label="Close full screen"
              onClick={() => setFullscreen(false)}
            >
              <X />
            </Button>
          </div>
        </div>
      )}
      {report && !isDemoMode && (
        <ReportCase target={{ type: "listing", id }} onClose={() => setReport(false)} />
      )}
      {report && isDemoMode && (
        <Dialog title="Report this listing" onClose={() => setReport(false)}>
          <p>Reports are demonstration tickets until the support service is connected.</p>
          <Button asChild>
            <Link to="/help" onClick={() => setReport(false)}>
              Open support form
            </Link>
          </Button>
        </Dialog>
      )}
    </main>
  );
}
