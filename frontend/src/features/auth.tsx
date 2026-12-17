import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { isDemoMode } from "@/services/mode";
import { authService, useMarketplace } from "@/services/store";
import { AuthCard } from "./auth-card";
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
      <Button type="button" size="lg" variant="secondary" onClick={openDemo}>
        {session ? "Return to the demo" : "Try the demo"}
      </Button>
    </AuthCard>
  );
}
