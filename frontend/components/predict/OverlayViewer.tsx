"use client";

import { useState } from "react";
import { CLASSES } from "@/lib/classes";
import styles from "./predict.module.css";

type Layer = "mask" | "heatmap" | "truth";

/**
 * The photo with one result layer on top. The user picks the layer (predicted terrain,
 * confidence heatmap or the experts' ground truth) and its opacity with a slider.
 * Opacity is plain CSS: the layer image is drawn on top with style={{ opacity }}.
 */
export default function OverlayViewer({ input, mask, heatmap, truth }: {
  input: string;
  mask?: string;
  heatmap?: string;
  truth?: string;
}) {
  const [layer, setLayer] = useState<Layer>("mask");
  const [opacity, setOpacity] = useState(0.55);
  const layers: { key: Layer; label: string; src?: string }[] = [
    { key: "mask", label: "Predicted terrain", src: mask },
    { key: "heatmap", label: "Confidence", src: heatmap },
    { key: "truth", label: "Expert labels", src: truth },
  ];
  const current = layers.find((l) => l.key === layer && l.src) ?? layers[0];

  return (
    <div>
      <div className="tabs" role="tablist" aria-label="Overlay layer">
        {layers.filter((l) => l.src).map((l) => (
          <button key={l.key} type="button" role="tab" className="tab" aria-selected={current.key === l.key}
            onClick={() => setLayer(l.key)}>
            {l.label}
          </button>
        ))}
      </div>
      <div className={styles.stage} style={{ marginTop: "0.75rem" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- base64 data URL from the API */}
        <img src={input} alt="Input NavCam photo" />
        {current.src && (
          // eslint-disable-next-line @next/next/no-img-element -- base64 data URL from the API
          <img src={current.src} alt={`${current.label} layer`} className={styles.layer} style={{ opacity }} />
        )}
      </div>
      <div className={styles.controls}>
        <label className="small" htmlFor="overlay-opacity">
          Layer opacity: <strong>{Math.round(opacity * 100)}%</strong>
        </label>
        <input id="overlay-opacity" type="range" min={0} max={1} step={0.05} value={opacity}
          onChange={(e) => setOpacity(Number(e.target.value))} />
        {current.key === "heatmap" ? (
          <div>
            <div className={styles.scale} aria-hidden />
            <div className="row-between small muted"><span>unsure (25%)</span><span>certain (100%)</span></div>
          </div>
        ) : (
          <div className={styles.legend} aria-label="Colour legend">
            {CLASSES.map((c) => (
              <span key={c.key}><span className={styles.swatch} style={{ background: c.color }} />{c.label}</span>
            ))}
            {current.key === "truth" && <span className="muted">transparent = not labelled</span>}
          </div>
        )}
      </div>
    </div>
  );
}
