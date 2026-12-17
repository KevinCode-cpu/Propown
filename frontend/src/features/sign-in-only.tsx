import { useHydrated } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { signOutAccount, usePhoneUser } from "@/services/accounts";
import { phoneAuthConfigured, signInError, signInWithGoogle } from "@/services/firebase-auth";
import { AuthCard, GoogleSignInLabel } from "./auth-card";

export function SignInOnly() {
  const user = usePhoneUser();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signIn() {
    setBusy(true);
    setError("");
    try {
      await signInWithGoogle();
    } catch (failure) {
      setError(signInError(failure, "Google sign-in could not be completed. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await signOutAccount();
    } catch {
      setError("Could not sign out. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard registerMode={false} standalone>
      {user ? (
        <>
          <p className="auth-note" role="status">
            Signed in with Google{user.email ? ` as ${user.email}` : ""}.
          </p>
          <Button type="button" variant="outline" size="lg" disabled={busy} onClick={signOut}>
            Sign out
          </Button>
        </>
      ) : (
        <>
          <div>
            <label htmlFor="sign-in-mobile">Mobile number</label>
            <div className="flex gap-2">
              <span className="phone-prefix">+91</span>
              <input id="sign-in-mobile" type="tel" disabled aria-describedby="sms-unavailable" />
            </div>
            <p className="auth-note mt-2 text-left" id="sms-unavailable">
              SMS sign-in is unavailable.
            </p>
          </div>
          <span className="auth-divider" aria-hidden="true">
            or
          </span>
          <Button
            type="button"
            className="google-auth-button"
            variant="outline"
            size="lg"
            disabled={!hydrated || !phoneAuthConfigured || busy}
            onClick={signIn}
          >
            <GoogleSignInLabel />
          </Button>
          {!phoneAuthConfigured && (
            <p className="auth-note">Google sign-in is temporarily unavailable.</p>
          )}
        </>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </AuthCard>
  );
}
