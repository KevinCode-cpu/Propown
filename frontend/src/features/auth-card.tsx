import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

export function AuthCard({
  registerMode,
  standalone = false,
  children,
}: {
  registerMode: boolean;
  standalone?: boolean;
  children: ReactNode;
}) {
  return (
    <main className={standalone ? "auth-page min-h-svh" : "auth-page"}>
      <section className="auth-card" aria-labelledby="auth-heading">
        <h1 id="auth-heading">{registerMode ? "Create your account" : "Sign in to ProPown"}</h1>
        <div className="auth-actions">{children}</div>
        {!standalone && (
          <Link className="auth-back-link" to="/buy">
            <ArrowLeft aria-hidden="true" size={15} /> Browse land
          </Link>
        )}
      </section>
    </main>
  );
}

export function GoogleSignInLabel() {
  return (
    <>
      <img src="/google-g.png" width={18} height={18} alt="" />
      Continue with Google
    </>
  );
}
