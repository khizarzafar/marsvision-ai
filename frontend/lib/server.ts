// Fetch helper for Server Components (runs on the Next.js server, never in the browser).
// It calls FastAPI directly (BACKEND_URL), not through the /api rewrite.

import "server-only";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

export type ServerResult<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * `next` controls caching:
 *   { revalidate: 60 } -> ISR: cached, refreshed in the background at most once a minute
 *   "no-store"         -> SSR: fetched fresh on every request
 * Never throws: when the API is down the page shows a fallback instead of crashing.
 */
export async function fetchBackend<T>(path: string, cache: { revalidate: number } | "no-store"): Promise<ServerResult<T>> {
  try {
    const res = await fetch(`${BACKEND_URL}${path}`,
      cache === "no-store" ? { cache: "no-store" } : { next: { revalidate: cache.revalidate } });
    if (!res.ok) return { ok: false, error: `The API answered ${res.status}.` };
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, error: "The API server is not reachable right now." };
  }
}
