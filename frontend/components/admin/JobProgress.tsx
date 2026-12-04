"use client";

import { useEffect, useRef } from "react";
import type { JobView } from "@/hooks/useJob";

/** Live progress bar + message log of a background job. */
export default function JobProgress({ job, title }: { job: JobView; title: string }) {
  const logRef = useRef<HTMLOListElement>(null);
  const pct = Math.round((job.progress ?? 0) * 100);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [job.log.length]);

  return (
    <div className="neu-inset" style={{ padding: "1rem 1.25rem", marginTop: "1rem" }}>
      <div className="row-between">
        <strong>{title}</strong>
        <span className={`badge ${job.status === "failed" ? "badge-high" : job.status === "done" ? "badge-low" : "badge-accent"}`}>
          {job.status}
        </span>
      </div>
      <progress className="progress" max={100} value={pct} aria-label={`${title} progress`}
        style={{ width: "100%", margin: "0.75rem 0 0.25rem" }}>{pct}%</progress>
      <div className="small" role="status" aria-live="polite">{pct}% · {job.message ?? ""}</div>
      {job.error && <div className="alert alert-error" role="alert" style={{ marginTop: "0.75rem" }}>{job.error}</div>}
      {job.log.length > 0 && (
        <ol ref={logRef} className="small mono muted" style={{ maxHeight: 180, overflowY: "auto", margin: "0.75rem 0 0", paddingLeft: "1.25rem" }}>
          {job.log.map((l, i) => <li key={i}>[{Math.round(l.progress * 100)}%] {l.message}</li>)}
        </ol>
      )}
    </div>
  );
}
