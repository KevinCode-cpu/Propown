import { createFileRoute, redirect } from "@tanstack/react-router";
import { AdminPage } from "@/features/admin";
import { pageHead } from "@/lib/metadata";
import { isDemoMode } from "@/services/mode";

export const Route = createFileRoute("/_authenticated/admin")({
  beforeLoad: () => {
    if (isDemoMode) throw redirect({ to: "/buy" });
  },
  head: () => pageHead("Administration", "Manage Propown accounts, listings and support cases."),
  component: AdminPage,
});
