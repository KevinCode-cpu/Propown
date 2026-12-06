import { units } from "./rules";
import type { Unit } from "./types";

export const rangeGroups = [
  { min: "min", max: "max", label: "budget" },
  { min: "minArea", max: "maxArea", label: "land area" },
  { min: "minPerUnit", max: "maxPerUnit", label: "price per unit" },
] as const;

export type RangeField = (typeof rangeGroups)[number]["min" | "max"];
export type BuyRanges = Partial<Record<RangeField, number | undefined>>;
export type BuySearch = BuyRanges & {
  location?: string;
  state?: string;
  district?: string;
  category?: string;
  radius?: number | undefined;
  sort?: string;
  unit?: Unit;
};

const numericLimit = 10 ** 20;
const amountText = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?$|^\.\d+$/;

export function readRangeValue(value: unknown): number | undefined {
  const text = typeof value === "string" ? value.trim() : "";
  const number =
    typeof value === "number"
      ? value
      : amountText.test(text)
        ? Number(text.replaceAll(",", ""))
        : Number.NaN;
  return Number.isFinite(number) && number >= 0 && number <= numericLimit ? number : undefined;
}

export function rangeError(ranges: BuyRanges) {
  for (const { min, max, label } of rangeGroups) {
    const left = ranges[min];
    const right = ranges[max];
    if (left !== undefined && right !== undefined && left > right) {
      return `Minimum ${label} must be at or below the maximum.`;
    }
  }
  return "";
}

export function parseBuySearch(raw: Record<string, unknown>): BuySearch {
  const result: BuySearch = {};
  for (const key of ["location", "state", "district", "category"] as const) {
    const value = raw[key];
    if (typeof value === "string" && value.trim()) result[key] = value.trim().slice(0, 160);
  }
  const sorts = ["recent", "nearest", "price-asc", "price-desc", "area-asc", "area-desc"];
  const sort = raw["sort"];
  if (typeof sort === "string" && sorts.includes(sort)) result.sort = sort;
  const unit = units.find((unit) => raw["unit"] === unit);
  if (unit) result.unit = unit;
  const radius = readRangeValue(raw["radius"]);
  if (radius && radius <= 1000) result.radius = radius;
  for (const group of rangeGroups) {
    for (const key of [group.min, group.max]) {
      const value = readRangeValue(raw[key]);
      if (value !== undefined) result[key] = value;
    }
  }
  return result;
}
