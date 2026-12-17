import { initializeApp } from "firebase/app";
import { getAuth, onAuthStateChanged, signOut, type Auth, type User } from "firebase/auth";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  firebaseWebConfig,
  firebaseWebConfigured,
  signInError,
  signInWithGoogle,
} from "@/services/firebase-auth";

export function HostedGoogleLogin() {
  const [session, setSession] = useState<{ auth: Auth; user: User | null }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!firebaseWebConfigured) return;

    // This page owns its Firebase session. The hosted marketplace uses its own sample data.
    const auth = getAuth(initializeApp(firebaseWebConfig, "propown-hosted-login"));
    auth.useDeviceLanguage();
    return onAuthStateChanged(auth, (user) => setSession({ auth, user }));
  }, []);

  async function continueWithGoogle() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      await signInWithGoogle(undefined, session.auth);
    } catch (failure) {
      setError(signInError(failure, "Google sign-in could not be completed. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function signOutFromGoogle() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      await signOut(session.auth);
    } catch {
      setError("Could not sign out. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-main container">
      <div className="auth-container">
        <section className="panel space-y-5" aria-labelledby="hosted-login-title">
          <h1 id="hosted-login-title">Sign in to ProPown</h1>
          {session?.user ? (
            <>
              <p className="subtitle" role="status">
                Signed in with Google.
              </p>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                disabled={busy}
                onClick={signOutFromGoogle}
              >
                Sign out
              </Button>
            </>
          ) : (
            <>
              <div>
                <label htmlFor="hosted-mobile">Mobile number</label>
                <div className="flex gap-2">
                  <span className="phone-prefix">+91</span>
                  <input
                    id="hosted-mobile"
                    type="tel"
                    disabled
                    aria-describedby="hosted-mobile-note"
                    className="disabled:bg-muted"
                  />
                </div>
                <p id="hosted-mobile-note" className="subtitle mt-2 text-xs">
                  SMS sign-in is unavailable.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="google-auth-button w-full"
                disabled={!session || busy}
                onClick={continueWithGoogle}
              >
                <img src="/google-g.png" width={18} height={18} alt="" />
                Continue with Google
              </Button>
              {!firebaseWebConfigured && (
                <p className="form-error" role="alert">
                  Google sign-in is temporarily unavailable.
                </p>
              )}
            </>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
