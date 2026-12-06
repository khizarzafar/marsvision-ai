"use client";

import { useState } from "react";
import styles from "./predict.module.css";
import Icon from "../Icon";

/**
 * Before / after comparison: the "after" image is clipped with CSS clip-path to the
 * slider position. The control is a real <input type="range">, so it works with the
 * keyboard (arrow keys) and screen readers, not only with a mouse drag.
 */
export default function BeforeAfterSlider({ before, after, beforeLabel = "Photo", afterLabel = "Terrain map" }: {
  before: string;
  after: string;
  beforeLabel?: string;
  afterLabel?: string;
}) {
  const [pos, setPos] = useState(50);
  return (
    <div className={styles.stage}>
      {/* eslint-disable-next-line @next/next/no-img-element -- base64 data URL from the API */}
      <img src={before} alt={beforeLabel} />
      {/* eslint-disable-next-line @next/next/no-img-element -- base64 data URL from the API */}
      <img src={after} alt={afterLabel} style={{ clipPath: `inset(0 0 0 ${pos}%)` }} />
      <span className={styles.tag} style={{ left: "0.5rem" }}>{beforeLabel}</span>
      <span className={styles.tag} style={{ right: "0.5rem" }}>{afterLabel}</span>
      <input className={styles.slider} type="range" min={0} max={100} value={pos}
        aria-label={`Slide between ${beforeLabel.toLowerCase()} and ${afterLabel.toLowerCase()}`}
        onChange={(e) => setPos(Number(e.target.value))} />
      <span className={styles.handle} style={{ left: `${pos}%` }} aria-hidden><span className={styles.knob}><Icon name="arrows-h" size={16} /></span></span>
    </div>
  );
}
