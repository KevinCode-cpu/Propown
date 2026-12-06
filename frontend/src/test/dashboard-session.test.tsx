import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { DashboardPage } from "@/features/account";
import { authService, store } from "@/services/store";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

vi.mock("@/components/marketplace/shell", () => ({
  AccountLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

it("removes the dashboard content cleanly when the active session is cleared", () => {
  store.reset();
  authService.login("buyer");
  render(<DashboardPage />);
  expect(screen.getByRole("heading", { name: "Hello, Demo Buyer." })).toBeInTheDocument();

  act(() => authService.logout());

  expect(screen.queryByRole("heading", { name: "Hello, Demo Buyer." })).not.toBeInTheDocument();
});
