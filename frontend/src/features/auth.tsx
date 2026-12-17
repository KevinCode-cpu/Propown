import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { isDemoMode } from "@/services/mode";
import { authService, useMarketplace } from "@/services/store";
import { AuthCard, GoogleSignInLabel } from "./auth-card";
import { PhoneLogin } from "./phone-login";

type LoginProps = { registerMode?: boolean; redirect?: string };

export function LoginPage(props: LoginProps) {
  return isDemoMode ? <DemoLogin {...props} /> : <PhoneLogin {...props} />;
}

function DemoLogin({ registerMode = false, redirect = "/dashboard" }: LoginProps) {
  const { session } = useMarketplace();
  const navigate = useNavigate();

  function openDemo() {
    if (!session) authService.login("buyer");
    void navigate({ href: redirect, replace: true });
  }

  return (
    <AuthCard registerMode={registerMode}>
      <Button asChild variant="outline" className="google-auth-button" size="lg">
        <a href="https://propown.onrender.com/login" aria-describedby="live-sign-in-note">
          <GoogleSignInLabel />
        </a>
      </Button>
      <p className="auth-note" id="live-sign-in-note">
        Google sign-in opens the live ProPown site.
      </p>
      <Button type="button" size="lg" variant="secondary" onClick={openDemo}>
        {session ? "Return to the demo" : "Try the demo"}
      </Button>
    </AuthCard>
  );
}
