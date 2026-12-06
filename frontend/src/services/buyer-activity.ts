import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { useEffect, useRef } from "react";
import { authorization, useAccount, usePhoneUser } from "./accounts";
import { api } from "./api";
import { type PublicProperty, withPhotoUrls } from "./catalog";
import { isDemoMode } from "./mode";
import { recentlyViewedService, useMarketplace } from "./store";

const savedPath = "/users/me/saved-properties";
const recentPath = "/users/me/recently-viewed";
const savedKey = (user: User | null) => ["saved-properties", user?.uid] as const;
const savedIdsKey = (user: User | null) => [...savedKey(user), "ids"] as const;
const recentKey = (user: User | null) => ["recently-viewed", user?.uid] as const;

type SavedPage = { items: PublicProperty[]; next_offset: number | null };

export function useSavedProperties(user: User | null) {
  return useInfiniteQuery({
    queryKey: [...savedKey(user), "list"],
    enabled: !isDemoMode && user !== null,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      if (!user) throw new Error("Sign in to view saved properties.");
      const { data } = await api.get<SavedPage>(savedPath, {
        params: { offset: pageParam },
        headers: await authorization(user),
        signal,
      });
      return { ...data, items: data.items.map(withPhotoUrls) };
    },
    getNextPageParam: (page) => page.next_offset ?? undefined,
  });
}

export function useSavedPropertyIds(user: User | null) {
  return useQuery({
    queryKey: savedIdsKey(user),
    enabled: !isDemoMode && user !== null,
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Sign in to view saved properties.");
      const { data } = await api.get<string[]>(`${savedPath}/ids`, {
        headers: await authorization(user),
        signal,
      });
      return data;
    },
  });
}

export function useChangeSavedProperty() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ user, id, saved }: { user: User; id: string; saved: boolean }) => {
      const path = `${savedPath}/${encodeURIComponent(id)}`;
      const config = { headers: await authorization(user) };
      if (saved) await api.put(path, undefined, config);
      else await api.delete(path, config);
    },
    onSuccess: async (_, { user, id, saved }) => {
      await client.cancelQueries({ queryKey: savedIdsKey(user), exact: true });
      client.setQueryData<string[]>(savedIdsKey(user), (previous) => {
        if (!previous) return previous;
        return saved ? [...new Set([...previous, id])] : previous.filter((value) => value !== id);
      });
      await client.invalidateQueries({ queryKey: savedKey(user) });
    },
  });
}

export function useRecentlyViewed(user: User | null) {
  return useQuery({
    queryKey: recentKey(user),
    enabled: !isDemoMode && user !== null,
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Sign in to view your property history.");
      const { data } = await api.get<PublicProperty[]>(recentPath, {
        headers: await authorization(user),
        signal,
      });
      return data.map(withPhotoUrls);
    },
  });
}

export function useRecordPropertyView(id: string | undefined) {
  const client = useQueryClient();
  const user = usePhoneUser();
  const complete = useAccount().data?.complete;
  const demoAccount = useMarketplace().session?.id;
  const viewer = isDemoMode ? demoAccount : complete ? user?.uid : undefined;
  const recorded = useRef<string | null>(null);
  useEffect(() => {
    if (!id || !viewer) {
      recorded.current = null;
      return;
    }
    const visit = `${viewer}:${id}`;
    if (recorded.current === visit) return;
    recorded.current = visit;
    if (isDemoMode) {
      recentlyViewedService.record(id);
    } else if (user) {
      void authorization(user)
        .then((headers) =>
          api.put(`${recentPath}/${encodeURIComponent(id)}`, undefined, { headers }),
        )
        .then(() => client.invalidateQueries({ queryKey: recentKey(user), exact: true }))
        .catch(() => {
          // History should never interrupt browsing. A subsequent visit records the view again.
          if (recorded.current === visit) recorded.current = null;
        });
    }
  }, [client, id, user, viewer]);
}

export function useClearRecentlyViewed() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (user: User) => {
      await api.delete(recentPath, { headers: await authorization(user) });
    },
    onSuccess: async (_, user) => {
      await client.cancelQueries({ queryKey: recentKey(user), exact: true });
      client.setQueryData(recentKey(user), []);
      await client.invalidateQueries({ queryKey: recentKey(user), exact: true });
    },
  });
}
