import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/features/discovery";
import { pageHead } from "@/lib/metadata";
import { isSignInOnly } from "@/services/mode";

export const Route = createFileRoute("/")({
  head: () =>
    isSignInOnly
      ? pageHead("Sign in", "Sign in to ProPown with your Google account.")
      : pageHead(
          "Buy and Sell Land Directly",
          "Discover land across India, connect directly with owners and pay a fair 0.05% commission per party.",
        ),
  component: HomePage,
});
