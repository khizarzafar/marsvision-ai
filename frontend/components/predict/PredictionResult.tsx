"use client";

// Everything we show about one prediction. Used by the workspace (right after predicting)
// and by the history detail page, so both look the same: one component, reused.

import { CLASSES, num, pct } from "@/lib/classes";
import type { PredictionDetail } from "@/lib/types";
import NeuCard from "../NeuCard";
import BeforeAfterSlider from "./BeforeAfterSlider";
import ClassBars from "./ClassBars";
import HazardGauge from "./HazardGauge";
import OverlayViewer from "./OverlayViewer";
import styles from "./predict.module.css";

export default function PredictionResult({ detail }: { detail: PredictionDetail }) {
  const out = detail.output;
  const input = detail.images.input;
  const gt = out.ground_truth;

  return (
    <div className="stack" style={{ gap: "var(--gap)" }}>
      <div className={styles.stats}>
        <Stat label="Model" value={out.model_name} small />
        <Stat label="Mean confidence" value={pct(out.confidence)} />
        <Stat label="Unsure pixels" value={`${out.low_confidence_pct.toFixed(1)}%`} hint="confidence below 60%" />
        <Stat label="CPU time" value={`${Math.round(out.latency_ms)} ms`} />
        {gt?.miou != null && <Stat label="mIoU vs experts" value={num(gt.miou)} />}
      </div>

      {!detail.quality.in_distribution && (
        <div className="alert alert-warning" role="status">
          <strong>This photo looks unlike the training images</strong>, so treat the result with care.
          <ul style={{ margin: "0.4rem 0 0" }}>
            {detail.quality.warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
        </div>
      )}

      {input ? (
        <div className="grid grid-2">
          <NeuCard title="Overlay" subtitle="Choose a layer and its opacity">
            <OverlayViewer input={input} mask={out.images.mask} heatmap={out.images.heatmap}
              truth={detail.images.ground_truth} />
          </NeuCard>
          <NeuCard title="Before / after" subtitle="Drag the handle (or use the arrow keys)">
            {out.images.mask && <BeforeAfterSlider before={input} after={out.images.mask} />}
          </NeuCard>
        </div>
      ) : (
        <div className="alert alert-warning">The stored images of this prediction are no longer available.</div>
      )}

      <div className="grid grid-2">
        <NeuCard title="Terrain mix" subtitle="Share of the photo the model gave to each class">
          <ClassBars values={out.class_percentages} confidence={out.class_confidence} />
        </NeuCard>
        <NeuCard title="Drivability" subtitle="Heuristic from the sand and big-rock share">
          <div className="grid grid-2">
            <HazardGauge hazard={out.hazard} label="Whole photo" />
            <HazardGauge hazard={out.near_field_hazard} label="Near the rover" />
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            “Near the rover” is the bottom third of the photo, the ground the wheels reach first.
            This score is a simple rule for illustration, not a navigation system.
          </p>
        </NeuCard>
      </div>

      {gt && (
        <NeuCard title="Compared with the expert labels"
          subtitle={`Scored on labelled pixels only (${gt.labelled_pct.toFixed(0)}% of the photo, ${gt.label_set} label set)`}>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th scope="col">Class</th><th scope="col">IoU</th></tr>
              </thead>
              <tbody>
                {CLASSES.map((c) => (
                  <tr key={c.key}>
                    <td><span className={styles.swatch} style={{ background: c.color }} />{c.label}</td>
                    <td className="mono">{gt.per_class_iou[c.key] == null ? "not in photo" : num(gt.per_class_iou[c.key])}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><th scope="row">Pixel accuracy</th><td className="mono">{pct(gt.pixel_accuracy)}</td></tr>
                <tr><th scope="row">Mean IoU</th><td className="mono">{num(gt.miou)}</td></tr>
              </tfoot>
            </table>
          </div>
        </NeuCard>
      )}
    </div>
  );
}

function Stat({ label, value, hint, small = false }: { label: string; value: string; hint?: string; small?: boolean }) {
  return (
    <div className={styles.stat} title={hint}>
      <div className={styles.statLabel}>{label}</div>
      <div className={styles.statValue} style={small ? { fontSize: "1rem" } : undefined}>{value}</div>
    </div>
  );
}
