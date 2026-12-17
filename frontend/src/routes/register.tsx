import { createFileRoute, redirect } from "@tanstack/react-router";
import { LoginPage, authSearch } from "@/features/auth";
import { pageHead } from "@/lib/metadata";
import { isHostedGoogleLogin } from "@/services/mode";
export const Route = createFileRoute("/register")({
  validateSearch: authSearch,
  beforeLoad: ({ search }) => {
    if (isHostedGoogleLogin) throw redirect({ to: "/login", search });
  },
  head: () => pageHead("Create an Account", "One Propown account for buying and selling land."),
  component: Page,
});
function Page() {
  return <LoginPage {...Route.useSearch()} registerMode />;
}
