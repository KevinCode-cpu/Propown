import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { HostedGoogleLogin } from "@/features/hosted-google-login";
import { AccountProvider } from "@/services/accounts";
import { authService, savedService, store } from "@/services/store";

const { firebase, navigate, popup } = vi.hoisted(() => ({
  firebase: {},
  navigate: vi.fn(),
  popup: vi.fn<() => Promise<User>>(),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
  useNavigate: () => navigate,
  useHydrated: () => true,
}));

let publishUser: (user: User | null) => void;
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, callback: typeof publishUser) => {
    publishUser = callback;
    callback(null);
    return () => {};
  },
}));

vi.mock("@/services/mode", () => ({ isDemoMode: true, isHostedGoogleLogin: true }));
vi.mock("@/services/firebase-auth", () => ({
  appAuth: () => firebase,
  hostedGoogleConfigured: true,
  signInWithGoogle: popup,
  signInError: () => "Google sign-in was closed. You can try again.",
}));

const googleUser = { uid: "example-user", displayName: "Example User" } as User;

beforeEach(() => {
  localStorage.clear();
  store.reset();
  vi.clearAllMocks();
});

it("opens the account after Google sign-in and keeps the phone field disabled", async () => {
  popup.mockImplementation(async () => {
    publishUser(googleUser);
    return googleUser;
  });
  render(
    <AccountProvider>
      <HostedGoogleLogin />
    </AccountProvider>,
  );

  const mobile = screen.getByRole("textbox", { name: "Mobile number" });
  const google = screen.getByRole("button", { name: "Continue with Google" });
  expect(screen.getByRole("heading", { name: "Welcome back." })).toBeVisible();
  expect(mobile).toBeDisabled();
  expect(mobile).toHaveValue("");
  expect(mobile).not.toHaveAttribute("placeholder");
  expect(google.compareDocumentPosition(mobile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole("button", { name: /demo|otp/i })).toBeNull();

  fireEvent.click(google);
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith({ href: "/my-listings", replace: true }),
  );
  expect(store.get().session).toMatchObject({
    id: "firebase:example-user",
    profile: { name: "Example User", mobile: "" },
  });
  expect(screen.queryByText("Signed in with Google.")).toBeNull();
});

it("returns to the requested page and clears the session when Firebase signs out", () => {
  render(
    <AccountProvider>
      <HostedGoogleLogin redirect="/saved" />
    </AccountProvider>,
  );

  act(() => publishUser(googleUser));
  expect(navigate).toHaveBeenCalledWith({ href: "/saved", replace: true });
  act(() => publishUser(null));
  expect(store.get().session).toBeNull();
  expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
});

it("lets the user retry if the Google popup closes", async () => {
  popup.mockRejectedValueOnce(new Error("Popup closed"));
  render(<HostedGoogleLogin />);

  fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Google sign-in was closed");
  expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  expect(navigate).not.toHaveBeenCalled();
});

it("restores visits by Firebase account without trusting a stored demonstration session", () => {
  authService.login("buyer");
  const legacyState = JSON.stringify(store.get());
  localStorage.setItem("propown-demo-v1", legacyState);
  store.reset();
  store.hydrate();
  expect(store.get().session).toBeNull();

  authService.syncHostedUser(googleUser);
  savedService.toggle("test-property");
  expect(JSON.parse(localStorage.getItem("propown-demo-v1")!).session).toBeNull();
  store.reset();

  authService.syncHostedUser({ uid: "different-user", displayName: "Different User" });
  expect(store.get().saved[store.get().session!.id]).toBeUndefined();
  authService.syncHostedUser(googleUser);
  expect(store.get().saved[store.get().session!.id]).toContain("test-property");
});
