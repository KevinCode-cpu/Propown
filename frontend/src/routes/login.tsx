import { createFileRoute } from "@tanstack/react-router";
import { LoginPage, authSearch } from "@/features/auth";
import { HostedGoogleLogin } from "@/features/hosted-google-login";
import { pageHead } from "@/lib/metadata";

const hostedGoogleLogin =
  import.meta.env["VITE_HOSTED_DEMO"] === "true" &&
  import.meta.env["VITE_HOSTED_GOOGLE_LOGIN"] === "true";

export const Route = createFileRoute("/login")({
  validateSearch: authSearch,
  head: () =>
    hostedGoogleLogin
      ? pageHead("Login", "Sign in to Propown with Google.")
      : pageHead("Login", "Sign into your Propown account with Google or your mobile number."),
  component: Page,
});
function Page() {
  const search = Route.useSearch();
  return hostedGoogleLogin ? <HostedGoogleLogin /> : <LoginPage {...search} />;
}
