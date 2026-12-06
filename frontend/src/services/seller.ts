import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { api } from "./api";
import { authorization } from "./accounts";
import { refreshInterest } from "./interest";
import type { Boundary, Coordinates, Property } from "./types";

export type SellerStatusAction = "Available" | "Inactive" | "Withdrawn" | "Sold";
export type ListingStatus =
  SellerStatusAction | "Draft" | "Reserved" | "Negotiating" | "Awaiting Confirmation";
export type ListingSummary = Pick<
  Property,
  "id" | "title" | "district" | "area" | "unit" | "pricePerUnit"
> & {
  status: ListingStatus;
  admin_hidden: boolean;
};
export type SellerPhoto = { id: string; url: string; name: string; file?: File };
export interface ListingDetail extends Omit<Property, "owner" | "photos"> {
  exact_location: Coordinates;
  boundary: Boundary | null;
  photos: SellerPhoto[];
}
type ListingInput = Omit<
  Property,
  "id" | "owner" | "published" | "confirmed" | "distance" | "photos" | "approximate"
> & {
  exact_location: Coordinates;
  boundary: Boundary | null;
  location_confirmed: boolean;
  declarations_accepted: boolean;
};

export function imagePreview(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export const sellerQueryKey = (user: User | null, id?: string) =>
  ["seller", user?.uid, ...(id ? [id] : [])] as const;

export function useSellerListings(user: User | null) {
  return useQuery({
    queryKey: sellerQueryKey(user),
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Sign in to manage listings.");
      return (
        await api.get<ListingSummary[]>("/seller/properties", {
          headers: await authorization(user),
          signal,
        })
      ).data;
    },
    enabled: Boolean(user),
  });
}

export function useSellerListing(user: User | null, id?: string) {
  return useQuery({
    queryKey: sellerQueryKey(user, id ?? "new"),
    queryFn: async ({ signal }): Promise<ListingDetail> => {
      if (!user || !id) throw new Error("Listing not found.");
      const path = `/seller/properties/${encodeURIComponent(id)}`;
      const headers = await authorization(user);
      const { data } = await api.get<Omit<ListingDetail, "photos"> & { photo_ids: string[] }>(
        path,
        { headers, signal },
      );
      const photos = await Promise.all(
        data.photo_ids.map(async (photoId, index) => {
          const response = await api.get<Blob>(`${path}/photos/${photoId}`, {
            headers,
            signal,
            responseType: "blob",
          });
          return {
            id: photoId,
            url: await imagePreview(response.data),
            name: `Property photograph ${index + 1}`,
          };
        }),
      );
      return { ...data, photos };
    },
    enabled: Boolean(user && id),
    retry: false,
    gcTime: 0,
  });
}

export async function saveSellerListing(
  user: User,
  id: string,
  listing: ListingInput,
  photos: SellerPhoto[],
  edit: boolean,
) {
  const form = new FormData();
  form.set(
    "listing",
    JSON.stringify({
      ...listing,
      photo_order: photos.map((photo) => (photo.file ? null : photo.id)),
    }),
  );
  for (const photo of photos) {
    if (photo.file) form.append("photos", photo.file);
  }
  const path = `/seller/properties/${encodeURIComponent(id)}`;
  const headers = await authorization(user);
  if (edit) await api.put(path, form, { headers });
  else await api.post(path, form, { headers });
}

export async function updateListingStatus(user: User, id: string, status: SellerStatusAction) {
  await api.patch(
    `/seller/properties/${encodeURIComponent(id)}/status`,
    { status },
    {
      headers: await authorization(user),
    },
  );
}

export async function refreshListings(queryClient: QueryClient, user: User, id: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: sellerQueryKey(user) }),
    queryClient.invalidateQueries({ queryKey: ["public-catalog"] }),
    queryClient.invalidateQueries({ queryKey: ["public-property", id] }),
    refreshInterest(queryClient, user),
  ]);
}
