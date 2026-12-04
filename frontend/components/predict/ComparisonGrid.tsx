"use client";

// Side-by-side view of several models on the same photo. One shared opacity slider
// controls every overlay, so the masks are compared under the same conditions.

import { useState } from "react";
import { CLASSES, num, pct } from "@/lib/classes";
import type { PredictionDetail } from "@/lib/types";
import NeuCard from "../NeuCard";
import ClassBars from "./ClassBars";
import styles from "./predict.module.css";

export default function ComparisonGrid({ detail }: { detail: PredictionDetail }) {
  const [opacity, setOpacity] = useState(0.6);
  const [layer, setLayer] = useState<"mask" | "heatmap">("mask");
  const input = detail.images.input;
  const truth = detail.images.ground_truth;
  // the best model on this photo (by mIoU vs experts if we have labels, else by confidence)
  const score = (o: PredictionDetail["output"]) => o.ground_truth?.miou ?? o.confidence;
  const best = detail.comparison.reduce((a, b) => (score(b) > score(a) ? b : a), detail.comparison[0]);

  return (
    <div className="stack" style={{ gap: "var(--gap)" }}>
      <NeuCard>
        <div className="row-between">
          <div className="tabs" role="tablist" aria-label="Layer">
            <button type="button" role="tab" className="tab" aria-selected={layer === "mask"}
              onClick={() => setLayer("mask")}>Terrain</button>
            <button type="button" role="tab" className="tab" aria-selected={layer === "heatmap"}
              onClick={() => setLayer("heatmap")}>Confidence</button>
          </div>
          <div style={{ minWidth: 220, flex: "0 1 320px" }}>
            <label htmlFor="cmp-opacity" className="small">Overlay opacity: {Math.round(opacity * 100)}%</label>
            <input id="cmp-opacity" type="range" min={0} max={1} step={0.05} value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))} />
          </div>
        </div>
        <div className={styles.legend} style={{ marginTop: "0.75rem" }}>
          {CLASSES.map((c) => (
            <span key={c.key}><span className={styles.swatch} style={{ background: c.color }} />{c.label}</span>
          ))}
        </div>
      </NeuCard>

      <div className="grid grid-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
        {truth && input && (
          <NeuCard title="Expert labels" subtitle="What the scientists marked (the target)">
            <div className={styles.stage}>
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL */}
              <img src={input} alt="Input photo" />
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL */}
              <img src={truth} alt="Expert labels" className={styles.layer} style={{ opacity }} />
            </div>
          </NeuCard>
        )}
        {detail.comparison.map((o) => (
          <NeuCard key={o.model_key} title={o.model_name}
            subtitle={o === best ? (o.ground_truth ? "Best match with the experts" : "Most confident") : undefined}
            style={o === best ? { outline: "2px solid var(--accent)" } : undefined}>
            {input && (
              <div className={styles.stage}>
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL */}
                <img src={input} alt="Input photo" />
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL */}
                <img src={o.images[layer]} alt={`${o.model_name} ${layer === "mask" ? "terrain" : "confidence"} map`}
                  className={styles.layer} style={{ opacity }} />
              </div>
            )}
            <dl className={styles.stats} style={{ margin: "1rem 0" }}>
              <div className={styles.stat}><dt className={styles.statLabel}>Confidence</dt>
                <dd className={styles.statValue} style={{ margin: 0 }}>{pct(o.confidence, 0)}</dd></div>
              <div className={styles.stat}><dt className={styles.statLabel}>CPU time</dt>
                <dd className={styles.statValue} style={{ margin: 0 }}>{Math.round(o.latency_ms)} ms</dd></div>
              {o.ground_truth && (
                <div className={styles.stat}><dt className={styles.statLabel}>mIoU</dt>
                  <dd className={styles.statValue} style={{ margin: 0 }}>{num(o.ground_truth.miou)}</dd></div>
              )}
            </dl>
            <ClassBars values={o.class_percentages} confidence={o.class_confidence} />
          </NeuCard>
        ))}
      </div>
    </div>
  );
}
