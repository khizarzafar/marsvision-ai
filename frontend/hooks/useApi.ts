"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/api";

/**
 * Custom hook: load data from the API with loading / error state and a reload function.
 *
 *   const { data, error, loading, reload } = useApi<ModelList>("/models");
 *
 * Pass `null` as the path to skip loading (e.g. until a choice is made). When the path
 * changes, the old request is aborted so a slow old answer can't overwrite a newer one.
 */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState<boolean>(path !== null);
  const [version, setVersion] = useState(0);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    if (path === null) return;
    const ctrl = new AbortController();
    controller.current?.abort();
    controller.current = ctrl;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- start-of-request state
    setLoading(true);
    setError(null);
    api<T>(path, { signal: ctrl.signal })
      .then((d) => {
        if (!ctrl.signal.aborted) setData(d);
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        setError(e instanceof ApiError ? e : new ApiError(0, "error", String(e?.message ?? e)));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, loading, reload, setData };
}
