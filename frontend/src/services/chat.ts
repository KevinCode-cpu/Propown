import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { useEffect, useState } from "react";
import { authorization } from "./accounts";
import { api, openConversationSocket } from "./api";

export interface ChatMessage {
  id: number;
  text: string;
  moderated?: boolean;
  mine: boolean;
  sent_at: string;
}

interface ChatHistory {
  closed: boolean;
  items: ChatMessage[];
  next_before_id: number | null;
  read_through: number;
  peer_read_through: number;
}

interface InboxConversation {
  id: string;
  property_title: string;
  counterpart: "Buyer" | "Seller";
  activity_at: string;
  unread: number;
}

interface InboxPage {
  items: InboxConversation[];
  next_offset: number | null;
}

export const chatKey = (user: User | null) => ["chat", user?.uid] as const;
export const conversationPath = (id: string) => `/conversations/${encodeURIComponent(id)}`;

export function useChatInbox(user: User | null) {
  return useInfiniteQuery({
    queryKey: [...chatKey(user), "inbox"],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<InboxPage> => {
      if (!user) throw new Error("Sign in to view your messages.");
      return (
        await api.get<InboxPage>("/conversations", {
          params: { offset: pageParam },
          headers: await authorization(user),
          signal,
        })
      ).data;
    },
    getNextPageParam: (page) => page.next_offset ?? undefined,
    enabled: Boolean(user),
    retry: false,
    refetchInterval: 20_000,
  });
}

export function useChatUnread(user: User | null) {
  return useQuery({
    queryKey: [...chatKey(user), "unread"],
    queryFn: async ({ signal }) => {
      if (!user) return 0;
      return (
        await api.get<{ count: number }>("/conversations/unread-count", {
          headers: await authorization(user),
          signal,
        })
      ).data.count;
    },
    enabled: Boolean(user),
    retry: false,
    refetchInterval: 20_000,
  });
}

export function useChatHistory(user: User, id: string, live: boolean) {
  return useInfiniteQuery({
    queryKey: [...chatKey(user), "history", id],
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam, signal }): Promise<ChatHistory> =>
      (
        await api.get<ChatHistory>(`${conversationPath(id)}/messages`, {
          params: { before_id: pageParam },
          headers: await authorization(user),
          signal,
        })
      ).data,
    getNextPageParam: (page) => page.next_before_id ?? undefined,
    retry: false,
    refetchInterval: live ? false : 10_000,
  });
}

export async function sendChatMessage(user: User, id: string, key: string, text: string) {
  return (
    await api.post<ChatMessage>(
      `${conversationPath(id)}/messages`,
      { submission_key: key, text },
      { headers: await authorization(user) },
    )
  ).data;
}

export async function markChatRead(user: User, id: string, throughId: number) {
  await api.patch(
    `${conversationPath(id)}/read`,
    { through_id: throughId },
    {
      headers: await authorization(user),
    },
  );
}

export function useChatUpdates(user: User, id: string) {
  const queryClient = useQueryClient();
  const [live, setLive] = useState(false);
  useEffect(() => {
    let stopped = false;
    let attempts = 0;
    let socket: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function reconnect(delay: number) {
      if (!stopped) timer = setTimeout(open, delay);
    }
    function open() {
      if (stopped) return;
      try {
        socket = openConversationSocket(id);
      } catch {
        return;
      }
      const connection = socket;
      connection.onopen = () => {
        void user
          .getIdToken()
          .then((token) => {
            if (!stopped && connection.readyState === WebSocket.OPEN) {
              connection.send(JSON.stringify({ token }));
            }
          })
          .catch(() => connection.close());
      };
      connection.onmessage = ({ data }) => {
        if (stopped || typeof data !== "string") return;
        let event: { type?: string } | null;
        try {
          event = JSON.parse(data) as { type?: string } | null;
        } catch {
          return;
        }
        if (event?.type === "ready") {
          attempts = 0;
          setLive(true);
        }
        if (event?.type === "ready" || event?.type === "changed") {
          void queryClient.invalidateQueries({ queryKey: chatKey(user) });
        }
      };
      connection.onclose = ({ code }) => {
        if (stopped) return;
        setLive(false);
        if (code !== 1008) reconnect(code === 1000 ? 200 : Math.min(8000, 1000 * 2 ** attempts++));
      };
    }
    open();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, [user, id, queryClient]);
  return live;
}

export const refreshChat = (queryClient: QueryClient, user: User) =>
  queryClient.invalidateQueries({ queryKey: chatKey(user) });
