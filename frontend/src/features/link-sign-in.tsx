import { useQueryClient } from "@tanstack/react-query";
import type { ConfirmationResult, User } from "firebase/auth";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "@/components/marketplace/shared";
import { Button } from "@/components/ui/button";
import { accountQuery } from "@/services/accounts";
import {
  localVerificationCode,
  requestPhoneCode,
  signInWithGoogle,
  signInError,
  type PhoneRequest,
} from "@/services/firebase-auth";

export function LinkSignIn({
  user,
  mobile,
  email,
}: {
  user: User;
  mobile: string | null;
  email: string | null;
}) {
  const cache = useQueryClient();
  const host = useRef<HTMLDivElement>(null);
  const request = useRef<PhoneRequest | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState("");
  const [code, setCode] = useState("");
  const [confirmation, setConfirmation] = useState<ConfirmationResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => request.current?.cancel(), []);

  async function refreshProfile() {
    await user.getIdToken(true);
    await cache.invalidateQueries({ queryKey: accountQuery(user).queryKey });
  }

  async function linkGoogle() {
    setBusy(true);
    setError("");
    try {
      await signInWithGoogle(user);
      await refreshProfile();
    } catch (failure) {
      setError(signInError(failure, "Google could not be linked. Try again."));
    } finally {
      setBusy(false);
    }
  }

  function close() {
    if (busy) return;
    setOpen(false);
    setCode("");
    setNumber("");
    setConfirmation(undefined);
    setError("");
  }

  async function verifyPhone() {
    setBusy(true);
    setError("");
    try {
      if (confirmation) {
        await confirmation.confirm(code);
        await refreshProfile();
        setOpen(false);
        setConfirmation(undefined);
        setCode("");
        setNumber("");
      } else if (host.current) {
        const phone = `+91${number}`;
        request.current = requestPhoneCode(phone, host.current, user);
        const next = await request.current.confirmation;
        setCode(
          (await localVerificationCode(next.verificationId, phone).catch(() => undefined)) ?? "",
        );
        setConfirmation(next);
      }
    } catch (failure) {
      if (
        failure &&
        typeof failure === "object" &&
        "code" in failure &&
        (failure.code === "auth/code-expired" || failure.code === "auth/session-expired")
      ) {
        setConfirmation(undefined);
        setCode("");
      }
      setError(
        signInError(
          failure,
          confirmation ? "The number could not be linked." : "We couldn’t send an OTP.",
        ),
      );
    } finally {
      request.current?.cancel();
      request.current = undefined;
      setBusy(false);
    }
  }

  if (mobile && email) return null;
  return (
    <section className="panel max-w-2xl mt-4">
      <h2 className="font-semibold">Sign-in methods</h2>
      <p className="subtitle mt-2 mb-4">
        Link another method to sign in to this same Propown account.
      </p>
      {!email && (
        <Button
          className="google-auth-button"
          variant="outline"
          disabled={busy}
          onClick={() => void linkGoogle()}
        >
          <img src="/google-g.png" width={18} height={18} alt="" />
          Link Google account
        </Button>
      )}
      {!mobile && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            setError("");
            setOpen(true);
          }}
        >
          Link mobile number
        </Button>
      )}
      {!open && error && (
        <p role="alert" className="form-error mt-3">
          {error}
        </p>
      )}
      {open && (
        <Dialog title="Link your mobile number" onClose={close}>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void verifyPhone();
            }}
          >
            {confirmation ? (
              <label>
                Verification code
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  autoComplete="one-time-code"
                  maxLength={6}
                  inputMode="numeric"
                  required
                />
              </label>
            ) : (
              <label>
                Indian mobile number (+91)
                <input
                  value={number}
                  onChange={(event) => setNumber(event.target.value)}
                  autoComplete="tel-national"
                  maxLength={10}
                  type="tel"
                  required
                />
              </label>
            )}
            <div ref={host} />
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <Button
              type="submit"
              disabled={
                busy || (confirmation ? !/^[0-9]{6}$/.test(code) : !/^[6-9][0-9]{9}$/.test(number))
              }
            >
              {confirmation ? "Verify and link mobile" : "Send OTP"}
            </Button>
            {confirmation && (
              <Button
                type="button"
                variant="link"
                disabled={busy}
                onClick={() => {
                  setConfirmation(undefined);
                  setCode("");
                  setError("");
                }}
              >
                Request a new code
              </Button>
            )}
          </form>
        </Dialog>
      )}
    </section>
  );
}
