import type { Hazard } from "@/lib/types";
import styles from "./predict.module.css";

const LEVEL_COLOR = { low: "var(--success)", moderate: "var(--warning)", high: "var(--danger)" } as const;

/**
 * Semicircle gauge for the drivability score (0–100). The arc is an SVG path whose
 * visible length is set with stroke-dashoffset, so it animates when the value changes.
 * Heuristic (backend pipeline/model.py): risk = sand + 3 × big rock; drivability = 100 × (1 − risk).
 */
export default function HazardGauge({ hazard, label = "Whole photo" }: { hazard: Hazard; label?: string }) {
  const value = Math.max(0, Math.min(100, hazard.drivability));
  const length = Math.PI * 80; // half circle, radius 80
  return (
    <figure className={styles.gauge} style={{ margin: 0 }}>
      <svg viewBox="0 0 200 116" role="img"
        aria-label={`${label}: drivability ${value.toFixed(0)} out of 100, ${hazard.hazard_level} hazard`}>
        <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="var(--shadow-dark)" strokeWidth="16"
          strokeLinecap="round" />
        <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke={LEVEL_COLOR[hazard.hazard_level]}
          strokeWidth="16" strokeLinecap="round" strokeDasharray={length}
          strokeDashoffset={length * (1 - value / 100)} className={styles.gaugeArc} />
        <text x="100" y="88" textAnchor="middle" fontSize="30" fontWeight="500" fill="var(--text)"
          fontFamily="var(--font-display)">{value.toFixed(0)}</text>
        <text x="100" y="108" textAnchor="middle" fontSize="11" fill="var(--text-muted)">drivability / 100</text>
      </svg>
      <figcaption className="center small">
        <strong>{label}</strong>{" "}
        <span className={`badge badge-${hazard.hazard_level}`}>{hazard.hazard_level} hazard</span>
        <div className="muted">sand {hazard.sand_pct.toFixed(1)}% · big rock {hazard.big_rock_pct.toFixed(1)}%</div>
      </figcaption>
    </figure>
  );
}
