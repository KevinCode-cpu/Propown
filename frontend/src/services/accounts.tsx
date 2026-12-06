import { useQuery, queryOptions } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import { phoneAuth } from "./firebase-auth";
import type { Profile } from "./types";

export interface AccountProfile extends Omit<Profile, "mobile"> {
  mobile: string | null;
  email: string | null;
  id: string;
  complete: boolean;
  is_admin?: boolean;
  registered_at: string;
}

const UserContext = createContext<User | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    const auth = phoneAuth();
    return auth ? onAuthStateChanged(auth, setUser) : undefined;
  }, []);
  return <UserContext.Provider value={user}>{children}</UserContext.Provider>;
}

export const usePhoneUser = () => useContext(UserContext);
export const authorization = async (user: User) => ({
  Authorization: `Bearer ${await user.getIdToken()}`,
});

export function accountQuery(user: User | null) {
  return queryOptions({
    queryKey: ["account", user?.uid],
    queryFn: async ({ signal }): Promise<AccountProfile> => {
      if (!user) throw new Error("Sign in to view your account.");
      return (
        await api.get<AccountProfile>("/users/me", { headers: await authorization(user), signal })
      ).data;
    },
    enabled: user !== null,
    staleTime: 30_000,
    retry: false,
  });
}

export const useAccount = () => useQuery(accountQuery(usePhoneUser()));

export async function updateProfile(user: User, profile: Omit<Profile, "mobile">) {
  return (
    await api.put<AccountProfile>("/users/me", profile, { headers: await authorization(user) })
  ).data;
}

export async function signOutAccount() {
  const auth = phoneAuth();
  if (auth) await signOut(auth);
}

export function apiError(error: unknown, fallback: string) {
  if (isAxiosError(error)) {
    const detail: unknown = error.response?.data?.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && typeof detail[0]?.msg === "string") {
      return detail[0].msg.replace(/^Value error, /, "");
    }
    return fallback;
  }
  return error instanceof Error ? error.message : fallback;
}
