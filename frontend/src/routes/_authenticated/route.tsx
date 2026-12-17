import { createFileRoute, Navigate, Outlet, redirect, useLocation } from "@tanstack/react-router";
import { authService, store, useMarketplace } from "@/services/store";
import { isDemoMode, isHostedGoogleLogin } from "@/services/mode";
import { accountQuery, apiError } from "@/services/accounts";
import { signedInUser } from "@/services/firebase-auth";
import { isAxiosError } from "axios";
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location, context }) => {
    if (typeof window === "undefined") return;
    if (!isDemoMode) {
      const path = location.pathname.replace(/\/$/, "");
      if (
        !/^\/(sell|profile|complete-profile|admin|requests|notifications|payments|saved|recently-viewed|messages(?:\/[^/]+)?|deals(?:\/[^/]+(?:\/(?:payment|contact|refund))?)?|my-listings(?:\/[^/]+\/edit)?)$/.test(
          path,
        )
      ) {
        throw redirect({ to: "/buy" });
      }
      const user = await signedInUser();
      if (!user) throw redirect({ to: "/login", search: { redirect: location.href } });
      const account = await context.queryClient
        .ensureQueryData(accountQuery(user))
        .catch((error: unknown) => {
          if (isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)) {
            throw redirect({ to: "/login", search: { redirect: location.href } });
          }
          throw new Error(apiError(error, "Your account could not be loaded. Please try again."));
        });
      if (!account.complete && path !== "/complete-profile") {
        throw redirect({ to: "/complete-profile", search: { redirect: location.href } });
      }
      return;
    }
    if (isHostedGoogleLogin) {
      authService.syncHostedUser(await signedInUser());
    } else {
      store.hydrate();
    }
    if (!store.get().session) throw redirect({ to: "/login", search: { redirect: location.href } });
  },
  component: isHostedGoogleLogin ? HostedAccountOutlet : Outlet,
});

function HostedAccountOutlet() {
  const { session } = useMarketplace();
  const href = useLocation({ select: (location) => location.href });
  return session ? <Outlet /> : <Navigate to="/login" search={{ redirect: href }} replace />;
}
