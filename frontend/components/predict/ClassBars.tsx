import { CLASSES } from "@/lib/classes";
import type { ClassName } from "@/lib/types";
import styles from "./predict.module.css";

/** Share of the photo per terrain class (values are percentages, 0–100). */
export default function ClassBars({ values, confidence }: {
  values: Record<ClassName, number>;
  confidence?: Record<ClassName, number | null>;
}) {
  return (
    <ul className={styles.bars}>
      {CLASSES.map((c) => {
        const v = values[c.key] ?? 0;
        const conf = confidence?.[c.key];
        return (
          <li key={c.key} className={styles.barRow}
            title={`${c.meaning}${conf != null ? ` · model confidence ${(conf * 100).toFixed(0)}%` : ""}`}>
            <span><span className={styles.swatch} style={{ background: c.color }} />{c.label}</span>
            <span className={styles.barTrack} role="img" aria-label={`${c.label}: ${v.toFixed(1)} percent`}>
              <span className={styles.barFill} style={{ display: "block", width: `${v}%`, background: c.color }} />
            </span>
            <span className={styles.barValue}>{v.toFixed(1)}%</span>
          </li>
        );
      })}
    </ul>
  );
}
