import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { api, publicMediaUrl } from "./api";
import type { BuySearch } from "./catalog-filters";
import { isDemoMode } from "./mode";
import type { Coordinates, Property } from "./types";

export type PublicProperty = Omit<Property, "owner" | "status"> & {
  status: "Available";
  interestOpen: boolean;
};

type CatalogFilters = BuySearch & {
  origin?: Coordinates;
  limit?: number;
};

interface CatalogPage {
  items: PublicProperty[];
  total: number;
  next_offset: number | null;
  origin: Coordinates | null;
}

export const isPropertyNotFound = (error: unknown) =>
  isAxiosError(error) && error.response?.status === 404;

export function withPhotoUrls(property: PublicProperty): PublicProperty {
  return { ...property, ...(property.photos && { photos: property.photos.map(publicMediaUrl) }) };
}

export function useCatalog(filters: CatalogFilters, enabled = true) {
  const { minArea, maxArea, minPerUnit, maxPerUnit, origin, ...shared } = filters;
  const params = {
    ...shared,
    min_area: minArea,
    max_area: maxArea,
    min_per_unit: minPerUnit,
    max_per_unit: maxPerUnit,
    latitude: origin?.[0],
    longitude: origin?.[1],
  };
  return useInfiniteQuery({
    queryKey: ["public-catalog", params],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<CatalogPage> => {
      const response = await api.get<CatalogPage>("/properties", {
        params: { ...params, offset: pageParam },
        signal,
      });
      return { ...response.data, items: response.data.items.map(withPhotoUrls) };
    },
    getNextPageParam: (lastPage) => lastPage.next_offset ?? undefined,
    enabled: enabled && !isDemoMode && typeof window !== "undefined",
    staleTime: 30_000,
    retry: 1,
  });
}

export function useCatalogDistricts(state: string) {
  return useQuery({
    queryKey: ["public-catalog", "districts", state],
    queryFn: async ({ signal }) =>
      (
        await api.get<string[]>("/properties/filters/districts", {
          params: { state },
          signal,
        })
      ).data,
    enabled: !isDemoMode && Boolean(state) && typeof window !== "undefined",
    staleTime: 30_000,
    retry: false,
  });
}

export function useCatalogProperty(id: string) {
  return useQuery({
    queryKey: ["public-property", id],
    queryFn: async ({ signal }) => {
      const response = await api.get<PublicProperty>(`/properties/${encodeURIComponent(id)}`, {
        signal,
      });
      return withPhotoUrls(response.data);
    },
    enabled: !isDemoMode && typeof window !== "undefined",
    retry: (count, error) => count < 1 && !isPropertyNotFound(error),
  });
}
