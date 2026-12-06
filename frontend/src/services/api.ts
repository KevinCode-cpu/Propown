import axios from "axios";
export const api = axios.create({
  baseURL:
    import.meta.env["VITE_API_BASE_URL"] ||
    (import.meta.env.DEV ? "http://127.0.0.1:8000/api/v1" : "/api/v1"),
  timeout: 15000,
});
export function publicMediaUrl(path: string) {
  if (!path.startsWith("/api/v1/property-photos/")) return path;
  const base = api.defaults.baseURL ?? "";
  return `${base.replace(/\/api\/v1\/?$/, "")}${path}`;
}
export function isSamplePhoto(path: string | undefined) {
  return path?.startsWith("/sample-plots/") ?? false;
}
export function openConversationSocket(conversationId: string) {
  const apiUrl = new URL(api.defaults.baseURL ?? "/api/v1", window.location.origin);
  const override = import.meta.env["VITE_WS_BASE_URL"];
  const url = override ? new URL(override, window.location.origin) : apiUrl;
  const prefix = url.pathname.replace(/\/$/, "") || apiUrl.pathname.replace(/\/$/, "");
  if (url.protocol === "http:") url.protocol = "ws:";
  if (url.protocol === "https:") url.protocol = "wss:";
  url.pathname = `${prefix}/conversations/${encodeURIComponent(conversationId)}/ws`;
  url.search = "";
  url.hash = "";
  return new WebSocket(url);
}
