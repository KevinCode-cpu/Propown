import { createFileRoute } from "@tanstack/react-router";
import { LoginPage, authSearch } from "@/features/auth";
import { HostedGoogleLogin } from "@/features/hosted-google-login";
import { pageHead } from "@/lib/metadata";
import { isHostedGoogleLogin } from "@/services/mode";

export const Route = createFileRoute("/login")({
  validateSearch: authSearch,
  head: () =>
    isHostedGoogleLogin
      ? pageHead("Login", "Sign in to Propown with Google.")
      : pageHead("Login", "Sign into your Propown account with Google or your mobile number."),
  component: Page,
});
function Page() {
  const search = Route.useSearch();
  return isHostedGoogleLogin ? <HostedGoogleLogin {...search} /> : <LoginPage {...search} />;
}
