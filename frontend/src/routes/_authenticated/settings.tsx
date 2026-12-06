import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/features/profile";
import { pageHead } from "@/lib/metadata";
export const Route = createFileRoute("/_authenticated/settings")({
  head: () =>
    pageHead(
      "Settings",
      "Manage your Propown settings in the connected marketplace demonstration.",
    ),
  component: Page,
});
function Page() {
  return (
    <main className="page-main container">
      <SettingsPage />
    </main>
  );
}
