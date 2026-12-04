"use client";

// Follow a background job live (admin: pipeline runs and fine-tuning).
//
// The server streams progress as server-sent events (SSE): lines like `data: {...}`.
// The browser's EventSource can't send our Authorization header, so we read the stream
// with fetch() and split it into events ourselves. If the stream breaks or goes silent
// for 10 s, we fall back to asking GET /jobs/{id} every 2 seconds.

import { useEffect, useState } from "react";
import { api, getAccessToken, refreshSession } from "@/lib/api";
import type { JobState } from "@/lib/types";

export interface JobView extends JobState {
  log: { t: number; progress: number; message: string }[];
}

const finished = (s?: string) => s === "done" || s === "failed";

export function useJob(jobId: string | null) {
  const [job, setJob] = useState<JobView | null>(null);

  useEffect(() => {
    if (!jobId) return;
    const ctrl = new AbortController();
    let stopped = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when a new job starts
    setJob({ status: "queued", progress: 0, message: "Waiting for the server…", log: [] });

    const apply = (ev: Partial<JobState> & { t?: number }) =>
      setJob((prev) => {
        const base = prev ?? { status: "queued" as const, progress: 0, message: null, log: [] };
        const log = ev.message && ev.t !== undefined
          ? [...base.log, { t: ev.t, progress: ev.progress ?? 0, message: ev.message }] : base.log;
        return { ...base, ...ev, log } as JobView;
      });

    async function poll() {
      while (!stopped) {
        try {
          const s = await api<JobState>(`/jobs/${jobId}`, { signal: ctrl.signal });
          apply({ ...s, events: undefined });
          if (finished(s.status)) return;
        } catch {
          if (ctrl.signal.aborted) return;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
    }

    async function stream(retried = false): Promise<void> {
      const res = await fetch(`/api/jobs/${jobId}/events`, {
        headers: { Authorization: `Bearer ${getAccessToken() ?? ""}`, Accept: "text/event-stream" },
        signal: ctrl.signal,
      });
      if (res.status === 401 && !retried && (await refreshSession())) return stream(true);
      if (!res.ok || !res.body) throw new Error(`stream failed (${res.status})`);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let last: string | undefined;
      // Watchdog: the server sends a keep-alive every 0.5 s. If nothing arrives for 10 s, a
      // proxy is probably holding the stream back, so give up on it and poll instead.
      let lastChunk = Date.now();
      const watchdog = setInterval(() => {
        if (Date.now() - lastChunk > 10_000) void reader.cancel();
      }, 2000);
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          lastChunk = Date.now();
          buffer += value;
          // events are separated by a blank line; keep any half-received event in the buffer
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";
          for (const part of parts) {
            const data = part.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n");
            if (!data) continue; // ": keep-alive" comment
            const ev = JSON.parse(data);
            last = ev.status;
            apply(ev);
          }
        }
      } finally {
        clearInterval(watchdog);
      }
      if (!finished(last)) throw new Error("stream ended early");
    }

    stream().catch(() => {
      if (!ctrl.signal.aborted) void poll();
    });
    return () => {
      stopped = true;
      ctrl.abort();
    };
  }, [jobId]);

  return job;
}
