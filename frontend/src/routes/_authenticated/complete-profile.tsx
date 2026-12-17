import { createFileRoute } from "@tanstack/react-router";
import { authSearch } from "@/lib/auth-search";
import { ProfilePage } from "@/features/profile";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/_authenticated/complete-profile")({
  validateSearch: authSearch,
  head: () =>
    pageHead(
      "Complete Your Profile",
      "Complete private account details and preferences for your Propown account.",
    ),
  component: Page,
});
function Page() {
  return (
    <main className="page-main container">
      <ProfilePage complete {...Route.useSearch()} />
    </main>
  );
}
