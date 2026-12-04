"use client";

import { useEffect, useState, type FormEvent } from "react";
import Button from "@/components/Button";
import { EmptyState, ErrorState, Loader } from "@/components/StateViews";
import { useApi } from "@/hooks/useApi";
import { useJob } from "@/hooks/useJob";
import { ApiError, api } from "@/lib/api";
import { dateTime } from "@/lib/classes";
import type { JobState } from "@/lib/types";
import JobProgress from "./JobProgress";

const STAGES = [
  { key: "gather", label: "1 · Gather", help: "download + validate the images (Kaggle)" },
  { key: "clean", label: "2 · Clean", help: "duplicates, missing files, outliers" },
  { key: "features", label: "3 · Features", help: "resize, normalise, scaler" },
  // Stage 4 (the model) is not a batch job: it is loaded by the API itself (Models tab).
  { key: "evaluate", label: "5 · Evaluate", help: "metrics for every model" },
] as const;

/** Admin: run pipeline stages in the background and watch them live. */
export default function PipelinePanel() {
  const recent = useApi<{ items: JobState[]; running: string | null }>("/admin/jobs?limit=10");
  const [stages, setStages] = useState<string[]>(["clean", "features", "evaluate"]);
  const [includeTrain, setIncludeTrain] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJob(jobId);
  const reloadRecent = recent.reload;

  // a job already running (e.g. started in another tab)? follow it
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- adopt the server's running job once
    if (!jobId && recent.data?.running) setJobId(recent.data.running);
  }, [recent.data?.running, jobId]);
  useEffect(() => {
    if (job?.status === "done" || job?.status === "failed") reloadRecent();
  }, [job?.status, reloadRecent]);

  const toggle = (key: string) =>
    setStages((s) => (s.includes(key) ? s.filter((x) => x !== key) : [...s, key]));

  async function start(e: FormEvent) {
    e.preventDefault();
    if (!stages.length) {
      setFormError("Choose at least one stage.");
      return;
    }
    setFormError(null);
    setStarting(true);
    try {
      const r = await api<{ job_id: string }>("/admin/pipeline/run", {
        method: "POST", json: { stages, include_train: includeTrain },
      });
      setJobId(r.job_id);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not start the pipeline");
    } finally {
      setStarting(false);
    }
  }

  const running = job && !["done", "failed"].includes(job.status);

  return (
    <div className="stack" style={{ gap: "1.25rem" }}>
      <form onSubmit={start} noValidate>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontWeight: 700, marginBottom: "0.5rem" }}>Stages to run (in order)</legend>
          <div className="grid grid-2">
            {STAGES.map((s) => (
              <label key={s.key} className="neu-inset row" style={{ padding: "0.7rem 0.9rem", cursor: "pointer" }}>
                <input type="checkbox" checked={stages.includes(s.key)} onChange={() => toggle(s.key)} disabled={!!running} />
                <span><strong>{s.label}</strong> <span className="small muted">— {s.help}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="row small" style={{ margin: "0.9rem 0" }}>
          <input type="checkbox" checked={includeTrain} onChange={(e) => setIncludeTrain(e.target.checked)} disabled={!!running} />
          Also evaluate on the 1,288 training images (for the train vs test chart; slower)
        </label>
        {formError && <div className="field-error" role="alert" style={{ marginBottom: "0.75rem" }}>{formError}</div>}
        <Button type="submit" variant="primary" loading={starting} disabled={!!running}>Run pipeline</Button>
      </form>

      {job && <JobProgress job={job} title="Pipeline run" />}

      <div>
        <h3>Recent jobs</h3>
        {recent.loading && !recent.data ? <Loader compact /> : recent.error ? <ErrorState message={recent.error.message} onRetry={recent.reload} />
          : !recent.data?.items.length ? <EmptyState title="No jobs yet" /> : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th scope="col">Started</th><th scope="col">Kind</th><th scope="col">By</th>
                    <th scope="col">Status</th><th scope="col">Message</th></tr>
                </thead>
                <tbody>
                  {recent.data.items.map((j) => (
                    <tr key={j.id}>
                      <td className="small">{j.created_at ? dateTime(j.created_at) : "–"}</td>
                      <td>{j.kind}{Array.isArray(j.params?.stages) ? `: ${(j.params.stages as string[]).join(", ")}` : ""}</td>
                      <td>{j.created_by}</td>
                      <td><span className={`badge ${j.status === "failed" ? "badge-high" : j.status === "done" ? "badge-low" : "badge-accent"}`}>{j.status}</span></td>
                      <td className="small" style={{ maxWidth: 360, overflowWrap: "anywhere" }}>{j.error ?? j.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>
    </div>
  );
}
