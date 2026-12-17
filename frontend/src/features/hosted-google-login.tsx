import { Link, useHydrated, useNavigate } from "@tanstack/react-router";
import { Phone } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { hostedGoogleConfigured, signInError, signInWithGoogle } from "@/services/firebase-auth";
import { useMarketplace } from "@/services/store";

export function HostedGoogleLogin({ redirect = "/my-listings" }: { redirect?: string }) {
  const { session } = useMarketplace();
  const hydrated = useHydrated();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function continueWithGoogle() {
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

  useEffect(() => {
    if (!session) return;
    const url = new URL(redirect, window.location.origin);
    const destination =
      url.origin === window.location.origin &&
      !/^\/(login|register|verify-otp)(?:\/|$)/i.test(url.pathname)
        ? redirect
        : "/my-listings";
    void navigate({ href: destination, replace: true });
  }, [navigate, redirect, session]);

  if (session) return null;

  return (
    <main className="page-main container">
      <div className="auth-container">
        <section className="panel" aria-labelledby="hosted-login-title">
          <div className="auth-icon">
            <Phone />
          </div>
          <h1 id="hosted-login-title">Welcome back.</h1>
          <p className="subtitle mb-6">Sign in with Google to access your Propown account.</p>
          <Button
            type="button"
            className="google-auth-button w-full mb-5"
            variant="outline"
            disabled={busy || !hydrated || !hostedGoogleConfigured}
            onClick={() => void continueWithGoogle()}
          >
            <img src="/google-g.png" width={18} height={18} alt="" />
            Continue with Google
          </Button>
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
          <p id="hosted-mobile-note" className="subtitle text-xs mt-4">
            SMS sign-in is unavailable.
          </p>
          {(!hostedGoogleConfigured || error) && (
            <p className="form-error mt-3" role="alert">
              {error || "Google sign-in is temporarily unavailable."}
            </p>
          )}
          <Button variant="link" asChild className="w-full mt-4">
            <Link to="/buy">Browse land</Link>
          </Button>
        </section>
      </div>
    </main>
  );
}
