import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import { expect, it, vi } from "vitest";
import { HostedGoogleLogin } from "@/features/hosted-google-login";

const { firebase, popup } = vi.hoisted(() => ({
  firebase: { useDeviceLanguage: vi.fn() },
  popup: vi.fn(async () => {}),
}));

vi.mock("firebase/app", () => ({ initializeApp: vi.fn() }));

let publishUser: (user: User | null) => void;
vi.mock("firebase/auth", () => ({
  getAuth: () => firebase,
  onAuthStateChanged: (_auth: unknown, callback: typeof publishUser) => {
    publishUser = callback;
    callback(null);
    return () => {};
  },
  signOut: vi.fn(),
}));

vi.mock("@/services/firebase-auth", () => ({
  firebaseWebConfig: {},
  firebaseWebConfigured: true,
  signInWithGoogle: popup,
}));

it("keeps the phone blank and uses a Firebase popup without offering demo access or leaving the page", async () => {
  const initialUrl = window.location.href;
  render(<HostedGoogleLogin />);

  const mobile = screen.getByRole("textbox", { name: "Mobile number" });
  const google = screen.getByRole("button", { name: "Continue with Google" });
  expect(mobile).toBeDisabled();
  expect(mobile).toHaveValue("");
  expect(mobile).not.toHaveAttribute("placeholder");
  expect(mobile.compareDocumentPosition(google) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole("button", { name: /demo|send code|verify code/i })).toBeNull();

  fireEvent.click(google);
  await waitFor(() => expect(popup).toHaveBeenCalledWith(undefined, firebase));
  act(() => publishUser({ uid: "signed-in-user" } as User));
  expect(screen.getByRole("status")).toHaveTextContent("Signed in with Google.");
  expect(window.location.href).toBe(initialUrl);
});
