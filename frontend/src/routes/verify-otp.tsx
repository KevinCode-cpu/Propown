import { createFileRoute, redirect } from "@tanstack/react-router";
import { LoginPage, authSearch } from "@/features/auth";
import { pageHead } from "@/lib/metadata";
import { isDemoMode, isHostedGoogleLogin } from "@/services/mode";
export const Route = createFileRoute("/verify-otp")({
  beforeLoad: ({ search }) => {
    if (isHostedGoogleLogin) throw redirect({ to: "/login", search });
    if (!isDemoMode) throw redirect({ to: "/login" });
  },
  validateSearch: authSearch,
  head: () =>
    pageHead(
      "Verify Demo OTP",
      "Verify a clearly labeled demonstration code. No real SMS verification occurs.",
    ),
  component: Page,
});
function Page() {
  return <LoginPage {...Route.useSearch()} otpMode />;
}
