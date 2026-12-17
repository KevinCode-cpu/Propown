import { useQueryClient } from "@tanstack/react-query";
import { Link, useHydrated, useNavigate } from "@tanstack/react-router";
import type { ConfirmationResult, User } from "firebase/auth";
import { ArrowRight, Phone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { accountQuery, apiError, usePhoneUser } from "@/services/accounts";
import {
  isPhoneEmulated,
  localVerificationCode,
  localVerificationCodesUrl,
  phoneAuthConfigured,
  requestPhoneCode,
  signInError,
  signInWithGoogle,
  type PhoneRequest,
} from "@/services/firebase-auth";

export function PhoneLogin({
  registerMode = false,
  redirect = "/my-listings",
}: {
  registerMode?: boolean;
  redirect?: string;
}) {
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [codeFilled, setCodeFilled] = useState(false);
  const [confirmation, setConfirmation] = useState<ConfirmationResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const request = useRef<PhoneRequest | undefined>(undefined);
  const user = usePhoneUser();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const hydrated = useHydrated();
  const localCodePage = confirmation && !codeFilled ? localVerificationCodesUrl()?.href : undefined;

  useEffect(() => () => request.current?.cancel(), []);

  async function continueWith(signedIn: User) {
    const account = await queryClient.fetchQuery(accountQuery(signedIn));
    if (account.complete) {
      await navigate({ href: redirect, replace: true });
    } else {
      await navigate({ to: "/complete-profile", search: { redirect }, replace: true });
    }
  }

  async function useGoogle() {
    setBusy(true);
    setError("");
    try {
      await continueWith(await signInWithGoogle());
    } catch (failure) {
      setError(signInError(failure, apiError(failure, "Google sign-in could not be completed.")));
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    if (!container.current) return;
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const phoneNumber = `+91${mobile}`;
      request.current = requestPhoneCode(phoneNumber, container.current);
      const next = await request.current.confirmation;
      const testCode = await localVerificationCode(next.verificationId, phoneNumber).catch(
        () => undefined,
      );
      setCode(testCode ?? "");
      setCodeFilled(Boolean(testCode));
      setConfirmation(next);
    } catch (failure) {
      setError(signInError(failure, "We couldn’t send an OTP. Check your number and try again."));
    } finally {
      request.current?.cancel();
      request.current = undefined;
      setBusy(false);
    }
  }

  async function verifyCode() {
    if (!confirmation && !user) return;
    setBusy(true);
    setError("");
    try {
      const verified = user ?? (await confirmation!.confirm(code)).user;
      await continueWith(verified);
    } catch (error) {
      const errorCode = error && typeof error === "object" && "code" in error ? error.code : "";
      switch (errorCode) {
        case "auth/invalid-verification-code":
          setError("That code is incorrect. Check it and try again.");
          break;
        case "auth/code-expired":
        case "auth/session-expired":
          setConfirmation(undefined);
          setCode("");
          setCodeFilled(false);
          setError("The code expired. Request a new OTP.");
          break;
        default:
          setError(apiError(error, "Your sign-in could not be completed. Try again."));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-main container">
      <div className="auth-container">
        <div className="panel">
          <div className="auth-icon">
            <Phone />
          </div>
          <h1>{registerMode ? "Join Propown." : "Welcome back."}</h1>
          <p className="subtitle mb-6">Sign in with Google or your Indian mobile number.</p>
          {!phoneAuthConfigured ? (
            <p className="notice">Sign-in will be available when Firebase is configured.</p>
          ) : (
            <>
              {isPhoneEmulated && (
                <p className="notice mb-5">Local Firebase testing. No SMS is sent.</p>
              )}
              {!user && (
                <Button
                  className="google-auth-button w-full mb-5"
                  variant="outline"
                  disabled={busy || !hydrated}
                  onClick={() => void useGoogle()}
                >
                  <img src="/google-g.png" width={18} height={18} alt="" />
                  Continue with Google
                </Button>
              )}
              {user ? (
                <Button className="w-full" disabled={busy} onClick={() => void verifyCode()}>
                  Continue to your account <ArrowRight />
                </Button>
              ) : confirmation ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void verifyCode();
                  }}
                >
                  <label htmlFor="live-otp">Verification code</label>
                  <input
                    id="live-otp"
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                  />
                  {codeFilled && (
                    <p className="subtitle mt-2 text-xs" role="status">
                      The local test code is filled in. Click Verify OTP to sign in.
                    </p>
                  )}
                  {localCodePage && (
                    <p className="subtitle mt-2 text-xs">
                      <a
                        className="text-primary underline"
                        href={localCodePage}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open the local test code page
                      </a>
                    </p>
                  )}
                  <Button
                    type="submit"
                    className="w-full mt-4"
                    disabled={busy || !/^\d{6}$/.test(code)}
                  >
                    Verify OTP <ArrowRight />
                  </Button>
                  <Button
                    variant="link"
                    className="w-full"
                    disabled={busy}
                    onClick={() => {
                      setConfirmation(undefined);
                      setCode("");
                      setCodeFilled(false);
                      setError("");
                    }}
                  >
                    Use another number or request a new code
                  </Button>
                </form>
              ) : (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void sendCode();
                  }}
                >
                  <label htmlFor="live-mobile">Mobile number</label>
                  <div className="flex gap-2">
                    <span className="phone-prefix">+91</span>
                    <input
                      id="live-mobile"
                      type="tel"
                      maxLength={10}
                      autoComplete="tel-national"
                      value={mobile}
                      onChange={(event) => setMobile(event.target.value)}
                      required
                    />
                  </div>
                  <Button type="submit" className="w-full mt-4" disabled={busy || !hydrated}>
                    Send OTP <ArrowRight />
                  </Button>
                  <p className="subtitle text-xs mt-4">
                    {isPhoneEmulated
                      ? "Use a fictional 10-digit mobile number to request a test code."
                      : "Firebase verifies your number. Standard SMS rates may apply."}
                  </p>
                </form>
              )}
              <div ref={container} />
              {error && (
                <p className="form-error mt-3" role="alert">
                  {error}
                </p>
              )}
            </>
          )}
          <Button variant="link" asChild className="w-full mt-4">
            <Link to="/buy">Browse land</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
