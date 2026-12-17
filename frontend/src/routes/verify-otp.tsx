import { createFileRoute, redirect } from "@tanstack/react-router";
import { authSearch } from "@/lib/auth-search";

export const Route = createFileRoute("/verify-otp")({
  validateSearch: authSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/login", search, replace: true });
  },
});
