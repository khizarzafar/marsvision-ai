"use client";

import { useEffect, useState, type FormEvent } from "react";
import Button from "@/components/Button";
import { ErrorState, Loader } from "@/components/StateViews";
import { useApi } from "@/hooks/useApi";
import { useJob } from "@/hooks/useJob";
import { ApiError, api } from "@/lib/api";
import { dateTime, num } from "@/lib/classes";
import type { ModelList } from "@/lib/types";
import JobProgress from "./JobProgress";

/** Admin: see loaded models, reload them from disk, switch the active one, fine-tune. */
export default function ModelsPanel() {
  const { data, error, loading, reload } = useApi<ModelList>("/models");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [base, setBase] = useState("");
  const [steps, setSteps] = useState("200");
  const [stepsError, setStepsError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJob(jobId);

  // when the fine-tune job finishes, the new model is registered: refresh the list
  useEffect(() => {
    if (job?.status === "done") reload();
  }, [job?.status, reload]);

  async function action(name: string, fn: () => Promise<string>) {
    setBusy(name);
    setMessage(null);
    try {
      setMessage({ ok: true, text: await fn() });
      reload();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof ApiError ? e.message : "Action failed" });
    } finally {
      setBusy(null);
    }
  }

  async function startFinetune(e: FormEvent) {
    e.preventDefault();
    const n = Number(steps);
    if (!Number.isInteger(n) || n < 10 || n > 2000) {
      setStepsError("Enter a whole number from 10 to 2000.");
      return;
    }
    setStepsError(null);
    await action("finetune", async () => {
      const res = await api<{ job_id: string }>("/admin/models/finetune", {
        method: "POST", json: { base_key: base || data?.active, steps: n },
      });
      setJobId(res.job_id);
      return "Fine-tuning started. Progress is shown below.";
    });
  }

  if (loading && !data) return <Loader compact />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return null;
  const jobRunning = job && !["done", "failed"].includes(job.status);

  return (
    <div className="stack" style={{ gap: "1.25rem" }}>
      {message && <div className={`alert ${message.ok ? "alert-success" : "alert-error"}`} role="status">{message.text}</div>}
      <div className="table-wrap">
        <table className="data">
          <caption className="sr-only">Loaded models</caption>
          <thead>
            <tr>
              <th scope="col">Model</th><th scope="col">Version</th><th scope="col" className="num">Params</th>
              <th scope="col" className="num">Val mIoU</th><th scope="col">Loaded</th><th scope="col">Default</th>
            </tr>
          </thead>
          <tbody>
            {data.models.map((m) => (
              <tr key={m.key}>
                <td>
                  <strong>{m.display_name}</strong>
                  <div className="small muted">{m.architecture} · {m.loss}{m.parent ? ` · from ${m.parent}` : ""}</div>
                </td>
                <td className="mono small">{m.version}</td>
                <td className="num mono">{m.params_millions.toFixed(1)} M</td>
                <td className="num mono">{num(m.val_miou)}</td>
                <td className="small">{dateTime(m.loaded_at)}</td>
                <td>
                  {m.key === data.active ? <span className="badge badge-accent">active</span> : (
                    <Button size="sm" loading={busy === m.key} disabled={!!busy}
                      onClick={() => action(m.key, async () => {
                        await api("/admin/models/active", { method: "PUT", json: { key: m.key } });
                        return `${m.display_name} is now the default model.`;
                      })}>Make active</Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <Button loading={busy === "reload"} disabled={!!busy || !!jobRunning}
          onClick={() => action("reload", async () => {
            const r = await api<{ reloaded: string[] }>("/admin/models/reload", { method: "POST" });
            return `Reloaded ${r.reloaded.length} checkpoints from disk.`;
          })}>Reload models from disk</Button>
        <span className="small muted">Use after copying a new checkpoint into backend/models/.</span>
      </div>

      <form onSubmit={startFinetune} noValidate className="neu-inset" style={{ padding: "1rem 1.25rem" }}>
        <h3>Fine-tune (light retraining)</h3>
        <p className="small muted">
          Trains only the decoder (the encoder stays frozen) on the gathered training images, on the CPU.
          The result is saved as a new model version and evaluated; it becomes active only if you choose it.
        </p>
        <div className="grid grid-2">
          <div className="field">
            <label htmlFor="ft-base">Start from</label>
            <select id="ft-base" className="select" value={base || data.active} onChange={(e) => setBase(e.target.value)}>
              {data.models.map((m) => <option key={m.key} value={m.key}>{m.display_name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ft-steps">Training steps (10–2000)</label>
            <input id="ft-steps" className="input" inputMode="numeric" value={steps} aria-invalid={!!stepsError}
              aria-describedby={stepsError ? "ft-steps-error" : "ft-steps-hint"} onChange={(e) => setSteps(e.target.value)} />
            {stepsError ? <div id="ft-steps-error" className="field-error" role="alert">{stepsError}</div>
              : <div id="ft-steps-hint" className="field-hint">200 steps take roughly 5–10 minutes on this CPU.</div>}
          </div>
        </div>
        <Button type="submit" variant="primary" loading={busy === "finetune"} disabled={!!busy || !!jobRunning}>
          Start fine-tuning
        </Button>
        {job && <JobProgress job={job} title="Fine-tuning" />}
      </form>
    </div>
  );
}
