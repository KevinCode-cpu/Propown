import { createFileRoute } from "@tanstack/react-router";
import { LoginPage, authSearch } from "@/features/auth";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/register")({
  validateSearch: authSearch,
  head: () => pageHead("Create an Account", "One Propown account for buying and selling land."),
  component: Page,
});
function Page() {
  return <LoginPage {...Route.useSearch()} registerMode />;
}
