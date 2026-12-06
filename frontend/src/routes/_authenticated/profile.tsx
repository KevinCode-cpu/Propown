import { createFileRoute } from "@tanstack/react-router";
import { ProfilePage } from "@/features/profile";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/_authenticated/profile")({
  head: () =>
    pageHead(
      "My Profile",
      "Manage your Propown my profile in the connected marketplace demonstration.",
    ),
  component: Page,
});
function Page() {
  return (
    <main className="page-main container">
      <ProfilePage />
    </main>
  );
}
