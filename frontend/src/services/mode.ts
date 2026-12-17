export const isDemoMode =
  import.meta.env["VITE_HOSTED_DEMO"] === "true" ||
  (import.meta.env.DEV && import.meta.env["VITE_USE_MOCK_API"] === "true");

export const isHostedGoogleLogin =
  import.meta.env["VITE_HOSTED_DEMO"] === "true" &&
  import.meta.env["VITE_HOSTED_GOOGLE_LOGIN"] === "true";

export const commissionCheckoutPaused =
  !isDemoMode && import.meta.env["VITE_COMMISSION_CHECKOUT_PAUSED"] === "true";
