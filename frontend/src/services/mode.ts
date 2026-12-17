export const isDemoMode = import.meta.env.DEV && import.meta.env["VITE_USE_MOCK_API"] === "true";

export const isSignInOnly =
  import.meta.env["VITE_SIGN_IN_ONLY"] === "true" || import.meta.env["VITE_HOSTED_DEMO"] === "true";
