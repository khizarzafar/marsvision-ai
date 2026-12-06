// /pipeline — SSR (server-side rendering on every request).
// The pipeline status changes whenever an admin runs a stage, and it must never be stale,
// so the page is rendered fresh for each visitor (`dynamic = "force-dynamic"`, no cache).

import type { Metadata } from "next";
import NeuCard from "@/components/NeuCard";
import { dateTime, num, pct } from "@/lib/classes";
import { fetchBackend } from "@/lib/server";
import type { PipelineSummary } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Data pipeline",
  description: "How MarsVision AI gathers, cleans, prepares and evaluates its AI4Mars data.",
};


export default async function PipelinePage() {
  const result = await fetchBackend<PipelineSummary>("/public/pipeline-summary", "no-store");
  if (!result.ok) {
    return (
      <>
        <PageHeader />
        <div className="alert alert-warning" role="status">Pipeline status unavailable: {result.error}</div>
      </>
    );
  }
  const { gather, clean, features, evaluate } = result.data;

  return (
    <>
      <PageHeader />
      <ol className="pipeline-steps">
        <Stage n={1} title="Gather" when={gather?.created_at}
          lead="Download the photos, labels and masks from the Kaggle mirror of AI4Mars, then check every record with a Pydantic schema.">
          {gather && (
            <dl className="kv">
              <Kv k="Images selected" v={gather.selected} />
              <Kv k="Files downloaded" v={gather.files - gather.download_failures} />
              <Kv k="Valid records" v={`${gather.valid_records} (${gather.valid_train} train / ${gather.valid_test} test)`} />
              <Kv k="Rejected records" v={gather.rejected_records} />
            </dl>
          )}
        </Stage>

        <Stage n={2} title="Clean" when={clean?.created_at}
          lead="Remove duplicates, missing files and broken frames, fill in missing sol groups, and flag statistical outliers (IQR rule fitted on the training photos).">
          {clean && (
            <>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th scope="col">Rows</th><th scope="col" className="num">Before</th><th scope="col" className="num">After</th></tr></thead>
                  <tbody>
                    {(["rows", "train", "test"] as const).map((k) => (
                      <tr key={k}><th scope="row">{k === "rows" ? "All images" : k === "train" ? "Training" : "Test"}</th>
                        <td className="num mono">{clean.before[k]}</td><td className="num mono">{clean.after[k]}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <dl className="kv">
                {Object.entries(clean.removed_by_reason).map(([reason, count]) => (
                  <Kv key={reason} k={`Removed: ${reason}`} v={count} />
                ))}
                <Kv k="Sol groups filled in" v={clean.sol_groups_imputed} />
              </dl>
            </>
          )}
        </Stage>

        <Stage n={3} title="Features" when={features?.created_at}
          lead="Turn each photo into model input, and compute per-image statistics scaled with a StandardScaler fitted on training data only.">
          {features && (
            <>
              <ul className="small" style={{ margin: "0 0 0.75rem", paddingLeft: "1.25rem" }}>
                {features.transformations.map((t) => <li key={t}>{t}</li>)}
              </ul>
              <dl className="kv">
                <Kv k="Training images prepared" v={features.train_images} />
                <Kv k="Test images prepared (all, so Evaluate can also score them before cleaning)" v={features.test_images} />
                <Kv k="Saved artifact" v={features.artifact} />
              </dl>
            </>
          )}
        </Stage>

        <Stage n={4} title="Model" status="runs inside the API"
          lead="Not a batch job: when the API starts, it loads the four trained checkpoints and the preprocessing artifact once, then every prediction runs on the CPU with the same Stage 3 functions.">
          <dl className="kv">
            <Kv k="Checkpoints" v="backend/models/*.pt (4)" />
            <Kv k="Device" v="CPU, 4 threads" />
            <Kv k="Light retraining" v="Admin → Models → Fine-tune" />
          </dl>
        </Stage>

        <Stage n={5} title="Evaluate" when={evaluate?.created_at}
          lead="Score every model on the held-out expert test photos with our own metric code, and on the training photos to check for over-fitting.">
          {evaluate && (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th scope="col">Model</th><th scope="col" className="num">Test mIoU</th>
                    <th scope="col" className="num">Before cleaning</th><th scope="col" className="num">Pixel acc.</th>
                    <th scope="col" className="num">Train mIoU</th></tr>
                </thead>
                <tbody>
                  {Object.entries(evaluate.models).map(([key, m]) => (
                    <tr key={key}>
                      <th scope="row" className="mono small">{key}</th>
                      <td className="num mono">{num(m.miou_test_min3)}</td>
                      <td className="num mono">{num(m.miou_test_min3_uncleaned)}</td>
                      <td className="num mono">{pct(m.pixel_accuracy_test_min3)}</td>
                      <td className="num mono">{num(m.miou_train)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Stage>
      </ol>
      <p className="small muted">Rendered on the server at {new Date().toISOString().slice(11, 19)} UTC for this request.</p>
    </>
  );
}

function PageHeader() {
  return (
    <header className="page-header">
      <h1>Data pipeline</h1>
      <p>
        Five backend stages turn the raw AI4Mars download into the numbers on the leaderboard. The
        batch stages save a summary to MongoDB; this page shows the latest one of each.
      </p>
    </header>
  );
}

function Stage({ n, title, lead, when, status, children }: {
  n: number; title: string; lead: string; when?: string; status?: string; children: React.ReactNode;
}) {
  // status: a fixed badge text for a stage that has no run date (the model stage).
  const badge = status ?? (when ? `ran ${dateTime(when)}` : "not run yet");
  return (
    <li>
      <NeuCard>
        <div className="row-between">
          <h2 style={{ margin: 0, fontSize: "1.3rem" }}><span className="step-no" aria-hidden>{n}</span> {title}</h2>
          <span className={`badge ${status || when ? "badge-low" : ""}`}>{badge}</span>
        </div>
        <p className="muted">{lead}</p>
        {children}
      </NeuCard>
    </li>
  );
}

function Kv({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><dt className="small muted">{k}</dt><dd className="mono" style={{ margin: 0 }}>{v}</dd></div>;
}
