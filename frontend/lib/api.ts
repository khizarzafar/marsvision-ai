// API client used by every client component.
//
// * All calls go to /api/... on this site; next.config.ts forwards them to FastAPI.
// * The short-lived access token (15 min) is kept in memory only — never in localStorage,
//   where any injected script could read it.
// * The refresh token lives in an httpOnly cookie the browser sends automatically. When a
//   call returns 401 we ask /auth/refresh for a new access token once, then retry.

import type { TokenResponse, User } from "./types";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let accessToken: string | null = null;
let refreshPromise: Promise<TokenResponse | null> | null = null;
type Listener = (session: TokenResponse | null) => void;
const listeners = new Set<Listener>();

export function getAccessToken() {
  return accessToken;
}

/** Called by AuthProvider to hear about logins, refreshes and session expiry. */
export function onSessionChange(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setSession(session: TokenResponse | null) {
  accessToken = session?.access_token ?? null;
  listeners.forEach((l) => l(session));
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = await res.json();
    const err = body?.error;
    if (err?.message) return new ApiError(res.status, err.code ?? "error", err.message, err.details);
  } catch {
    /* not JSON */
  }
  const fallback =
    res.status === 502 || res.status === 503 || res.status === 504
      ? "The server is not reachable. Is the backend running?"
      : `Request failed (${res.status})`;
  return new ApiError(res.status, "http_error", fallback);
}

/** Ask for a new access token using the refresh cookie. Concurrent callers share one call. */
export function refreshSession(): Promise<TokenResponse | null> {
  if (!refreshPromise) {
    refreshPromise = fetch("/api/auth/refresh", { method: "POST", credentials: "same-origin" })
      .then(async (res) => {
        const session = res.ok ? ((await res.json()) as TokenResponse) : null;
        setSession(session);
        return session;
      })
      .catch(() => {
        setSession(null);
        return null;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export interface ApiOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  json?: unknown;
  form?: FormData | URLSearchParams;
  signal?: AbortSignal;
  auth?: boolean; // attach the token and refresh on 401 (default true)
}

export async function api<T>(path: string, opts: ApiOptions = {}, retried = false): Promise<T> {
  const { method = "GET", json, form, signal, auth = true } = opts;
  const headers: Record<string, string> = {};
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  let body: BodyInit | undefined;
  if (json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(json);
  } else if (form) {
    body = form; // the browser sets the multipart / urlencoded Content-Type itself
  }

  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers, body, signal, credentials: "same-origin" });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "network", "Can't reach the server. Check your connection.");
  }

  if (res.status === 401 && auth && !retried) {
    const session = await refreshSession();
    if (session) return api<T>(path, opts, true);
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// ---- auth calls ----------------------------------------------------------------------
export async function loginRequest(username: string, password: string): Promise<TokenResponse> {
  // OAuth2 password flow: form-encoded fields named exactly "username" and "password"
  const form = new URLSearchParams({ username, password });
  const session = await api<TokenResponse>("/token", { method: "POST", form, auth: false });
  setSession(session);
  return session;
}

export async function registerRequest(email: string, username: string, password: string): Promise<User> {
  return api<User>("/auth/register", { method: "POST", json: { email, username, password }, auth: false });
}

export async function logoutRequest(): Promise<void> {
  try {
    await api<void>("/auth/logout", { method: "POST", auth: false });
  } finally {
    setSession(null);
  }
}
