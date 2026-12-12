export const isDemoMode =
  import.meta.env["VITE_HOSTED_DEMO"] === "true" ||
  (import.meta.env.DEV && import.meta.env["VITE_USE_MOCK_API"] === "true");
