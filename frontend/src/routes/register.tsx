import { createFileRoute } from "@tanstack/react-router";
import { LoginPage } from "@/features/auth";
import { authSearch } from "@/lib/auth-search";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/register")({
  validateSearch: authSearch,
  head: () => pageHead("Create an Account", "One Propown account for buying and selling land."),
  component: Page,
});
function Page() {
  return <LoginPage {...Route.useSearch()} registerMode />;
}
