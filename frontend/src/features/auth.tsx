import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Phone, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { authService, useMarketplace } from "@/services/store";
import { act } from "@/components/marketplace/shared";
import { toast } from "sonner";
import { isDemoMode } from "@/services/mode";
import { PhoneLogin } from "./phone-login";
const phoneSchema = z.object({
  mobile: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number."),
});
export function authSearch(raw: Record<string, unknown>): { redirect?: string } {
  return typeof raw["redirect"] === "string" &&
    raw["redirect"].startsWith("/") &&
    !raw["redirect"].startsWith("//") &&
    !/[\\\u0000-\u001f\u007f]/.test(raw["redirect"])
    ? { redirect: raw["redirect"] }
    : {};
}
type LoginProps = { registerMode?: boolean; redirect?: string; otpMode?: boolean };

export function LoginPage(props: LoginProps) {
  return isDemoMode ? <DemoLogin {...props} /> : <PhoneLogin {...props} />;
}

function DemoLogin({ registerMode = false, redirect = "/dashboard", otpMode = false }: LoginProps) {
  const s = useMarketplace();
  const navigate = useNavigate();
  const [sent, setSent] = useState(otpMode);
  const [otp, setOtp] = useState("");
  const [countdown, setCountdown] = useState(0);
  const form = useForm<z.infer<typeof phoneSchema>>({
    resolver: zodResolver(phoneSchema),
    defaultValues: { mobile: "" },
  });
  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);
  function finish() {
    void navigate({ href: redirect });
  }
  function demo(p: "buyer" | "seller") {
    authService.login(p, form.getValues("mobile") || "9999999999");
    toast.success("Signed in to the demonstration account. No SMS verification occurred.");
    finish();
  }
  return (
    <main className="page-main container">
      <div className="auth-container">
        <div className="panel">
          <div className="auth-icon">
            <Phone />
          </div>
          <h1>{registerMode ? "Join Propown." : "Welcome back."}</h1>
          <p className="subtitle mb-6">One account. Buy land, sell land, connect directly.</p>
          <div className="notice mb-6">
            <ShieldCheck />
            <span>
              <strong>Demonstration authentication</strong>
              <br />
              No SMS is sent. Do not enter a real personal number; use 9999999999 and demo code
              123456.
            </span>
          </div>
          {!sent ? (
            <form
              onSubmit={form.handleSubmit(() => {
                setSent(true);
                setCountdown(30);
                toast.info("Demo code: 123456. No SMS was sent.");
              })}
            >
              <label htmlFor="mobile">Mobile number</label>
              <div className="flex gap-2">
                <span className="phone-prefix">+91</span>
                <input
                  id="mobile"
                  type="tel"
                  maxLength={10}
                  placeholder="9999999999"
                  {...form.register("mobile")}
                />
              </div>
              {form.formState.errors.mobile && (
                <p className="form-error">{form.formState.errors.mobile.message}</p>
              )}
              <Button type="submit" className="w-full mt-5">
                Send Demo OTP <ArrowRight />
              </Button>
            </form>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (otp !== "123456") {
                  toast.error("Invalid demonstration OTP. Use 123456.");
                  return;
                }
                demo("buyer");
              }}
            >
              <label htmlFor="otp">Demonstration OTP</label>
              <input
                id="otp"
                inputMode="numeric"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                maxLength={6}
                placeholder="123456"
              />
              <Button type="submit" className="w-full mt-4">
                Verify Demo OTP <ArrowRight />
              </Button>
              <Button
                variant="link"
                className="w-full mt-2"
                disabled={countdown > 0}
                onClick={() => {
                  setCountdown(30);
                  toast.info("Demo code: 123456");
                }}
              >
                {countdown > 0 ? `Resend in ${countdown}s` : "Resend Demo OTP"}
              </Button>
            </form>
          )}
          <div className="divider-label">Development-only quick access</div>
          <div className="actions mt-3">
            <Button variant="outline" className="flex-1" onClick={() => demo("buyer")}>
              Demo Buyer
            </Button>
            <Button variant="outline" className="flex-1" onClick={() => demo("seller")}>
              Demo Seller
            </Button>
          </div>
          <p className="text-xs text-muted-foreground text-center mt-6">
            {registerMode ? "Already have an account?" : "New to Propown?"}{" "}
            <Link
              className="text-primary font-semibold"
              to={registerMode ? "/login" : "/register"}
              search={{ redirect }}
            >
              {registerMode ? "Login" : "Register"}
            </Link>
          </p>
          {s.session && (
            <Button variant="link" className="w-full mt-3" onClick={finish}>
              Continue to your account
            </Button>
          )}
        </div>
      </div>
    </main>
  );
}
