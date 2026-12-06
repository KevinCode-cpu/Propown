import type { Coordinates, Deal, Property, Unit } from "./types";
import type { BuySearch } from "./catalog-filters";
import { distanceKm, matchesLocation } from "./locations";
export const units: Unit[] = [
  "Dismil",
  "Katha",
  "Bigha",
  "Acre",
  "Square Feet",
  "Square Metre",
  "Hectare",
];
export const categories = [
  "Residential",
  "Agricultural",
  "Commercial",
  "Industrial",
  "Mixed-use",
  "Other",
];
export const currency = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
export const compactPrice = (value: number) =>
  value >= 10000000
    ? `₹${+(value / 10000000).toFixed(2)} Cr`
    : value >= 100000
      ? `₹${+(value / 100000).toFixed(2)} Lakh`
      : currency(value);
// 0.05% of the agreed price, rounded to the nearest paise for the demo.
const commissionPaise = (value: number) => Math.round(Math.round(value * 100) / 2_000);
export const commission = (value: number) => commissionPaise(value) / 100;
export const mutuallyConfirmed = (deal: Deal) =>
  deal.buyerConfirmed && deal.sellerConfirmed && !deal.cancelled;
export const contactsUnlocked = (deal: Deal) =>
  mutuallyConfirmed(deal) && deal.buyerPaid && deal.sellerPaid;
export function refundPreview(deal: Deal) {
  const paid = commissionPaise(deal.area * deal.price);
  const unlocked = deal.buyerConfirmed && deal.sellerConfirmed && deal.buyerPaid && deal.sellerPaid;
  const deduction = unlocked ? Math.round(paid / 10) : 0;
  return {
    deduction: deduction / 100,
    amount: (paid - deduction) / 100,
    ready: !unlocked || (deal.buyerRefund && deal.sellerRefund),
  };
}
export function canRestoreAvailability(property: Property, deals: Deal[]) {
  return !deals.some((d) => d.propertyId === property.id && !d.cancelled && contactsUnlocked(d));
}
const sqm: Partial<Record<Unit, number>> = {
  Dismil: 40.468564224,
  Acre: 4046.8564224,
  "Square Feet": 0.09290304,
  "Square Metre": 1,
  Hectare: 10000,
};
export function convertArea(area: number, from: Unit, to: Unit) {
  if (from === to) return area;
  const a = sqm[from];
  const b = sqm[to];
  return a && b ? (area * a) / b : null;
}

function inRange(value: number | null, min?: number, max?: number) {
  if (value === null) return min === undefined && max === undefined;
  // The demo uses JavaScript numbers. Keep exact converted boundaries inclusive.
  const close = (bound: number) =>
    Math.abs(value - bound) <= Number.EPSILON * 4 * Math.max(Math.abs(value), Math.abs(bound));
  return (
    (min === undefined || value >= min || close(min)) &&
    (max === undefined || value <= max || close(max))
  );
}
export function discover(properties: Property[], filters: BuySearch & { origin?: Coordinates }) {
  const results = properties
    .map((property) => ({
      ...property,
      distance: filters.origin ? distanceKm(filters.origin, property.approximate) : null,
    }))
    .filter((p) => {
      const area = convertArea(p.area, p.unit, filters.unit ?? p.unit);
      const total = p.area * p.pricePerUnit;
      const perUnit = area ? total / area : null;
      return (
        p.status === "Available" &&
        (!filters.state || p.state.trim().toLowerCase() === filters.state.toLowerCase()) &&
        (!filters.district || p.district.trim().toLowerCase() === filters.district.toLowerCase()) &&
        (!filters.location ||
          filters.radius ||
          matchesLocation(`${p.locality} ${p.district} ${p.state} ${p.title}`, filters.location)) &&
        (!filters.category || p.category.toLowerCase() === filters.category.toLowerCase()) &&
        inRange(total, filters.min, filters.max) &&
        inRange(area, filters.minArea, filters.maxArea) &&
        (!filters.radius || (p.distance !== null && p.distance <= filters.radius)) &&
        inRange(perUnit, filters.minPerUnit, filters.maxPerUnit)
      );
    });
  function compareArea(a: Property, b: Property) {
    const target = filters.unit ?? "Square Metre";
    const first = convertArea(a.area, a.unit, target);
    const second = convertArea(b.area, b.unit, target);
    if (first !== null && second !== null)
      return filters.sort === "area-desc" ? second - first : first - second;
    // Keep unknown regional conversions separate, without inventing a conversion.
    if (first !== null) return -1;
    if (second !== null) return 1;
    const commonFirst = convertArea(a.area, a.unit, "Square Metre");
    const commonSecond = convertArea(b.area, b.unit, "Square Metre");
    if (commonFirst !== null && commonSecond !== null)
      return filters.sort === "area-desc" ? commonSecond - commonFirst : commonFirst - commonSecond;
    if (a.unit !== b.unit) return a.unit.localeCompare(b.unit);
    return filters.sort === "area-desc" ? b.area - a.area : a.area - b.area;
  }
  return results.sort((a, b) =>
    filters.sort === "price-asc"
      ? a.area * a.pricePerUnit - b.area * b.pricePerUnit
      : filters.sort === "price-desc"
        ? b.area * b.pricePerUnit - a.area * a.pricePerUnit
        : filters.sort === "area-asc" || filters.sort === "area-desc"
          ? compareArea(a, b)
          : filters.sort === "nearest"
            ? (a.distance ?? 0) - (b.distance ?? 0)
            : b.published.localeCompare(a.published),
  );
}
