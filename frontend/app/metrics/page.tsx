"use client";

// /metrics — evaluation dashboard (CSR). Every number is read live from the FastAPI
// /metrics endpoints, which serve what pipeline/evaluate.py computed on the held-out test set.

import { useState } from "react";
import ChartCard from "@/components/ChartCard";
import ConfusionMatrix from "@/components/charts/ConfusionMatrix";
import GeneralizationChart from "@/components/charts/GeneralizationChart";
import { OverallBars, PerClassBars } from "@/components/charts/MetricsBarChart";
import RocChart from "@/components/charts/RocChart";
import NeuCard from "@/components/NeuCard";
import { EmptyState, ErrorState, Loader } from "@/components/StateViews";
import { useApi } from "@/hooks/useApi";
import { CLASSES, SPLIT_LABEL, dateTime, num, pct } from "@/lib/classes";
import type { MetricSplit, MetricsDoc, MetricsSummaryRow, ModelList } from "@/lib/types";

const SPLITS: MetricSplit[] = ["test_min3", "test_min2", "test_min1", "test_min3_uncleaned", "train"];

export default function MetricsPage() {
  const models = useApi<ModelList>("/models");
  const summary = useApi<MetricsSummaryRow[]>("/metrics/summary");
  const [model, setModel] = useState("");
  const [split, setSplit] = useState<MetricSplit>("test_min3");
  const modelKey = model || models.data?.active || "";
  const metrics = useApi<MetricsDoc>(modelKey ? `/metrics?model=${encodeURIComponent(modelKey)}&split=${split}` : null);
  const m = metrics.data;
  const stale = metrics.loading && !!m; // keep the old charts (dimmed) while the new ones load
  const notFound = metrics.error?.status === 404;

  return (
    <>
      <header className="page-header">
        <h1>Model metrics</h1>
        <p>
          How well each model labels terrain on photos it never saw in training. Scores are computed
          by our own code from the confusion matrix of every test pixel; ROC curves come from the
          model&apos;s probabilities.
        </p>
      </header>

      {/* filters: one row, above everything they control */}
      <div className="filters">
        <div className="field">
          <label htmlFor="m-model">Model</label>
          {models.loading ? <Loader compact /> : models.error ? <ErrorState message={models.error.message} onRetry={models.reload} /> : (
            <select id="m-model" className="select" value={modelKey} onChange={(e) => setModel(e.target.value)}>
              {models.data?.models.map((x) => (
                <option key={x.key} value={x.key}>{x.display_name}{x.key === models.data?.active ? " (active)" : ""}</option>
              ))}
            </select>
          )}
        </div>
        <div className="field">
          <label htmlFor="m-split">Images</label>
          <select id="m-split" className="select" value={split} onChange={(e) => setSplit(e.target.value as MetricSplit)}>
            {SPLITS.map((s) => <option key={s} value={s}>{SPLIT_LABEL[s]}</option>)}
          </select>
        </div>
        {m && <p className="small muted" style={{ margin: 0 }}>
          {m.n_images} images · {(m.n_pixels / 1e6).toFixed(1)} M labelled pixels · version {m.model_version} ·
          evaluated {dateTime(m.created_at)}
        </p>}
      </div>

      {metrics.loading && !m ? <Loader label="Loading metrics…" />
        : notFound ? <EmptyState title="No evaluation yet for this choice" text={metrics.error?.message} />
        : metrics.error ? <ErrorState message={metrics.error.message} onRetry={metrics.reload} />
        : m && (
          <div className="stack" style={{ gap: "var(--gap)", opacity: stale ? 0.55 : 1, transition: "opacity 0.2s" }}
            aria-busy={stale}>
            <div className="grid grid-4">
              <Headline label="Mean IoU" value={num(m.miou)} />
              <Headline label="Pixel accuracy" value={pct(m.pixel_accuracy)} />
              <Headline label="Macro F1" value={pct(m.macro.f1)} />
              <Headline label="Big-rock IoU" value={num(m.per_class.find((p) => p.class === "big_rock")?.iou)} />
            </div>

            <div className="grid grid-2">
              <ChartCard title="Overall scores" subtitle="Accuracy, precision, recall, F1 and mean IoU">
                <OverallBars metrics={m} />
              </ChartCard>
              <ChartCard title="Confusion matrix" subtitle="Where the model's answers go, per true class">
                <ConfusionMatrix matrix={m.confusion_matrix} />
              </ChartCard>
            </div>

            <div className="grid grid-2">
              <ChartCard title="ROC curves" subtitle="One class against the rest; higher and further left is better">
                <RocChart roc={m.roc} />
              </ChartCard>
              <ChartCard title="Scores per class" subtitle="Precision, recall, F1 and IoU (intersection over union)">
                <PerClassBars metrics={m} />
              </ChartCard>
            </div>

            <NeuCard title="Table view" subtitle="The same per-class numbers as the charts">
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th scope="col">Class</th><th scope="col" className="num">Precision</th>
                      <th scope="col" className="num">Recall</th><th scope="col" className="num">F1</th>
                      <th scope="col" className="num">IoU</th><th scope="col" className="num">ROC AUC</th>
                      <th scope="col" className="num">Pixels</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CLASSES.map((c) => {
                      const p = m.per_class.find((x) => x.class === c.key);
                      return (
                        <tr key={c.key}>
                          <th scope="row">
                            <span className="chart-legend" style={{ display: "inline" }}>
                              <span className="key" style={{ background: `var(--series-${c.key})` }} />
                            </span>{c.label}
                          </th>
                          <td className="num mono">{pct(p?.precision)}</td>
                          <td className="num mono">{pct(p?.recall)}</td>
                          <td className="num mono">{pct(p?.f1)}</td>
                          <td className="num mono">{num(p?.iou)}</td>
                          <td className="num mono">{num(p?.auc)}</td>
                          <td className="num mono">{p?.support.toLocaleString() ?? "–"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </NeuCard>
          </div>
        )}

      <div style={{ marginTop: "var(--gap)" }}>
        <ChartCard title="Train vs test (generalisation)"
          subtitle="Mean IoU on training photos vs unseen expert-labelled test photos, for every model"
          loading={summary.loading} error={summary.error?.message} onRetry={summary.reload}
          empty={!summary.data?.length}>
          {summary.data && <GeneralizationChart rows={summary.data} />}
        </ChartCard>
      </div>
    </>
  );
}

function Headline({ label, value }: { label: string; value: string }) {
  return (
    <div className="neu center" style={{ padding: "1.2rem 1rem" }}>
      <div className="mono" style={{ fontSize: "1.9rem", fontWeight: 700, color: "var(--accent)" }}>{value}</div>
      <div className="small muted">{label}</div>
    </div>
  );
}
