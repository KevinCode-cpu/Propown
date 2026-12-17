import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { PhoneLogin } from "@/features/phone-login";
import { SignInOnly } from "@/features/sign-in-only";

const { navigate, googleSignIn } = vi.hoisted(() => ({
  navigate: vi.fn(),
  googleSignIn: vi.fn(async () => ({ uid: "google-user" })),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
  useHydrated: () => true,
  useNavigate: () => navigate,
}));

vi.mock("@/services/firebase-auth", () => ({
  isPhoneEmulated: false,
  phoneAuthConfigured: true,
  signInWithGoogle: googleSignIn,
}));

it("shows the empty phone form first and completes Google sign-in through Firebase", async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["account", "google-user"], { complete: true });
  render(
    <QueryClientProvider client={queryClient}>
      <PhoneLogin redirect="/saved" />
    </QueryClientProvider>,
  );

  const mobile = screen.getByRole("textbox", { name: "Mobile number" });
  const google = screen.getByRole("button", { name: "Continue with Google" });
  expect(mobile).toHaveValue("");
  expect(mobile).not.toHaveAttribute("placeholder");
  expect(mobile.compareDocumentPosition(google) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  fireEvent.click(google);
  expect(googleSignIn).toHaveBeenCalledOnce();
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ href: "/saved", replace: true }));
});

it("offers Google sign-in on the standalone page without an SMS form or external link", async () => {
  navigate.mockClear();
  googleSignIn.mockClear();
  render(<SignInOnly />);

  const mobile = screen.getByRole("textbox", { name: "Mobile number" });
  const google = screen.getByRole("button", { name: "Continue with Google" });
  expect(mobile).toBeDisabled();
  expect(mobile).toHaveValue("");
  expect(mobile.compareDocumentPosition(google) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();

  fireEvent.click(google);
  await waitFor(() => expect(google).toBeEnabled());
  expect(googleSignIn).toHaveBeenCalledOnce();
  expect(navigate).not.toHaveBeenCalled();
});
