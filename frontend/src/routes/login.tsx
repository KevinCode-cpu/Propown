import { createFileRoute } from "@tanstack/react-router";
import { LoginPage, authSearch } from "@/features/auth";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/login")({
  validateSearch: authSearch,
  head: () =>
    pageHead("Login", "Sign into your Propown account with Google or your mobile number."),
  component: Page,
});
function Page() {
  const search = Route.useSearch();
  return <LoginPage {...search} />;
}
