import { initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  linkWithPhoneNumber,
  linkWithPopup,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
  type Auth,
  type ConfirmationResult,
  type User,
} from "firebase/auth";
import { isDemoMode, isHostedGoogleLogin } from "./mode";

const firebaseWebConfig = {
  apiKey: import.meta.env["VITE_FIREBASE_API_KEY"],
  authDomain: import.meta.env["VITE_FIREBASE_AUTH_DOMAIN"],
  projectId: import.meta.env["VITE_FIREBASE_PROJECT_ID"],
  appId: import.meta.env["VITE_FIREBASE_APP_ID"],
};
const firebaseWebConfigured = Boolean(
  firebaseWebConfig.apiKey &&
  firebaseWebConfig.authDomain &&
  firebaseWebConfig.projectId &&
  firebaseWebConfig.appId,
);
const emulator = import.meta.env.DEV
  ? import.meta.env["VITE_FIREBASE_AUTH_EMULATOR_URL"]
  : undefined;
export const phoneAuthConfigured =
  !isDemoMode &&
  firebaseWebConfigured &&
  (!emulator || /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}\/?$/.test(emulator));
export const isPhoneEmulated = phoneAuthConfigured && Boolean(emulator);
export const hostedGoogleConfigured = isHostedGoogleLogin && firebaseWebConfigured;

export function localVerificationCodesUrl(): URL | undefined {
  if (
    !isPhoneEmulated ||
    !firebaseWebConfig.projectId?.startsWith("demo-") ||
    typeof window === "undefined" ||
    !["127.0.0.1", "localhost"].includes(window.location.hostname)
  ) {
    return undefined;
  }
  return new URL(
    `/emulator/v1/projects/${encodeURIComponent(firebaseWebConfig.projectId)}/verificationCodes`,
    emulator,
  );
}

export async function localVerificationCode(verificationId: string, phoneNumber: string) {
  const url = localVerificationCodesUrl();
  if (!url) return undefined;

  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(3500) });
  if (!response.ok) return undefined;
  const payload = (await response.json()) as {
    verificationCodes?: { sessionInfo?: string; phoneNumber?: string; code?: string }[];
  };
  const entry = payload.verificationCodes?.find(
    (item) => item.sessionInfo === verificationId && item.phoneNumber === phoneNumber,
  );
  return typeof entry?.code === "string" && /^\d{6}$/.test(entry.code) ? entry.code : undefined;
}

let auth: Auth | undefined;
export function phoneAuth() {
  if (typeof window === "undefined" || !phoneAuthConfigured) return null;
  if (!auth) {
    auth = getAuth(initializeApp(firebaseWebConfig, "propown"));
    if (emulator) connectAuthEmulator(auth, emulator);
    auth.useDeviceLanguage();
  }
  return auth;
}

let hostedAuth: Auth | undefined;
export function appAuth() {
  if (!isHostedGoogleLogin) return phoneAuth();
  if (typeof window === "undefined" || !hostedGoogleConfigured) return null;
  if (!hostedAuth) {
    hostedAuth = getAuth(initializeApp(firebaseWebConfig, "propown-hosted-login"));
    hostedAuth.useDeviceLanguage();
  }
  return hostedAuth;
}

export async function signInWithGoogle(user?: User): Promise<User> {
  const auth = appAuth();
  if (!auth) throw new Error("Firebase sign-in is unavailable.");
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const result = user ? await linkWithPopup(user, provider) : await signInWithPopup(auth, provider);
  return result.user;
}

export interface PhoneRequest {
  confirmation: Promise<ConfirmationResult>;
  cancel: () => void;
}

export function requestPhoneCode(
  phone: string,
  container: HTMLDivElement,
  user?: User,
): PhoneRequest {
  const auth = phoneAuth();
  if (!auth) throw new Error("Firebase sign-in is unavailable.");
  const verifier = new RecaptchaVerifier(auth, container, { size: "invisible" });
  let cleared = false;
  return {
    confirmation: user
      ? linkWithPhoneNumber(user, phone, verifier)
      : signInWithPhoneNumber(auth, phone, verifier),
    cancel() {
      if (!cleared) verifier.clear();
      cleared = true;
    },
  };
}

export function signInError(failure: unknown, fallback: string): string {
  const code = failure && typeof failure === "object" && "code" in failure ? failure.code : null;
  switch (code) {
    case "auth/operation-not-allowed":
      return "This sign-in method is unavailable. Choose another method or try again later.";
    case "auth/popup-blocked":
      return "Allow pop-ups for Propown and try Google sign-in again.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "Google sign-in was closed. You can try again.";
    case "auth/credential-already-in-use":
    case "auth/account-exists-with-different-credential":
      return "This sign-in method belongs to an existing account. Sign in to that account to manage it.";
    case "auth/invalid-verification-code":
      return "That code is incorrect. Check it and try again.";
    case "auth/code-expired":
    case "auth/session-expired":
      return "The code expired. Request a new OTP.";
    default:
      return fallback;
  }
}

export async function signedInUser(): Promise<User | null> {
  const instance = appAuth();
  await instance?.authStateReady();
  return instance?.currentUser ?? null;
}
