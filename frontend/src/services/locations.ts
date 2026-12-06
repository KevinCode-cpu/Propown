import { indiaLocations } from "@/data/india-locations";
import type { Coordinates, Property } from "./types";

export const states = indiaLocations.map((entry) => entry.state);
export const districtsFor = (state: string) =>
  indiaLocations.find((entry) => entry.state === state)?.districts ?? [];
export const locationSuggestions = [
  ...states,
  ...indiaLocations.flatMap(({ state, districts }) =>
    districts.map((district) => `${district}, ${state}`),
  ),
  "Jamshedpur",
];
export function locationParts(location: string) {
  const [district = "", explicitState = ""] = location.split(",").map((part) => part.trim());
  if (states.includes(location)) return { state: location, district: "" };
  const state = states.includes(explicitState)
    ? explicitState
    : (indiaLocations.find((entry) => entry.districts.includes(district))?.state ??
      (district === "Jamshedpur" ? "Jharkhand" : ""));
  return { state, district };
}
export const locationLabel = (state: string, district: string) =>
  district ? `${district}, ${state}` : state;
export function matchesLocation(text: string, location: string) {
  const normalized = text.toLowerCase();
  return location
    .toLowerCase()
    .split(/[,\s]+/)
    .every((part) => normalized.includes(part));
}

// Coarse state-level defaults only; users choose their approximate location on the map.
const centers: Record<string, [number, number]> = {
  "Andaman and Nicobar Islands": [11.7, 92.7],
  "Andhra Pradesh": [16, 80],
  "Arunachal Pradesh": [28, 94.5],
  Assam: [26.2, 92.9],
  Bihar: [25.6, 85.1],
  Chandigarh: [30.7, 76.8],
  Chhattisgarh: [21.3, 81.6],
  "Dadra and Nagar Haveli and Daman and Diu": [20.3, 73],
  Delhi: [28.6, 77.2],
  Goa: [15.3, 74.1],
  Gujarat: [22.3, 71.2],
  Haryana: [29.1, 76.1],
  "Himachal Pradesh": [31.8, 77.2],
  "Jammu and Kashmir": [34, 76],
  Jharkhand: [23.6, 85.5],
  Karnataka: [15.3, 75.7],
  Kerala: [10.9, 76.3],
  Ladakh: [34.2, 77.6],
  Lakshadweep: [10.6, 72.6],
  "Madhya Pradesh": [23.5, 78],
  Maharashtra: [19.8, 75.7],
  Manipur: [24.7, 93.9],
  Meghalaya: [25.5, 91.4],
  Mizoram: [23.2, 92.9],
  Nagaland: [26.2, 94.6],
  Odisha: [20.9, 85.1],
  Puducherry: [11.9, 79.8],
  Punjab: [31.1, 75.3],
  Rajasthan: [27, 74.2],
  Sikkim: [27.5, 88.5],
  "Tamil Nadu": [11.1, 78.7],
  Telangana: [18.1, 79],
  Tripura: [23.9, 91.7],
  "Uttar Pradesh": [26.8, 80.9],
  Uttarakhand: [30.1, 79],
  "West Bengal": [23, 87.9],
};
export const stateCenter = (state: string): [number, number] => centers[state] ?? [22.6, 79];

export function distanceKm(from: Coordinates, to: Coordinates) {
  const radians = Math.PI / 180;
  const fromLat = from[0] * radians;
  const toLat = to[0] * radians;
  const a =
    Math.sin((toLat - fromLat) / 2) ** 2 +
    Math.cos(fromLat) * Math.cos(toLat) * Math.sin(((to[1] - from[1]) * radians) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function searchOrigin(
  properties: Property[],
  state: string,
  district: string,
  text: string,
): Coordinates | undefined {
  const local =
    state || district || text
      ? properties.filter(
          (p) =>
            p.status === "Available" &&
            (!state || p.state.trim().toLowerCase() === state.toLowerCase()) &&
            (!district || p.district.trim().toLowerCase() === district.toLowerCase()) &&
            (!text || matchesLocation(`${p.locality} ${p.district} ${p.state} ${p.title}`, text)),
        )
      : [];
  if (local.length) {
    const sum = local.reduce<Coordinates>(
      ([lat, lng], p) => [lat + p.approximate[0], lng + p.approximate[1]],
      [0, 0],
    );
    return [sum[0] / local.length, sum[1] / local.length];
  }
  return undefined;
}
