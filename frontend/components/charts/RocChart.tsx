"use client";

// ROC curves, one per terrain class ("this class vs the rest"). The backend computed the
// points from the softmax probabilities of every test pixel; AUC = area under the curve
// (1.0 = perfect, 0.5 = guessing, the dashed diagonal).

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CLASSES } from "@/lib/classes";
import type { ClassName, RocCurve } from "@/lib/types";
import ChartTooltip from "./ChartTooltip";

const DASH: Record<ClassName, string | undefined> = { soil: undefined, bedrock: "6 3", sand: "2 3", big_rock: "10 3 2 3" };

/** Each class has its own x values; resample all of them on one FPR grid (0, 0.01, … 1)
 *  so a single tooltip can list every class at the same x. */
function resample(curves: Partial<Record<ClassName, RocCurve>>) {
  const sorted = Object.fromEntries(CLASSES.map((c) => {
    const curve = curves[c.key];
    const pts = curve ? curve.fpr.map((x, i) => [x, curve.tpr[i]] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]) : [];
    return [c.key, pts];
  })) as Record<ClassName, (readonly [number, number])[]>;
  return Array.from({ length: 101 }, (_, k) => {
    const x = k / 100;
    const row: Record<string, number | null> = { fpr: x };
    for (const c of CLASSES) row[c.key] = interpolate(sorted[c.key], x);
    return row;
  });
}

function interpolate(pts: (readonly [number, number])[], x: number): number | null {
  if (!pts.length) return null;
  let best = pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (x1 >= x) return x1 === x0 ? Math.max(y0, y1) : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    best = y1;
  }
  return best;
}

export default function RocChart({ roc }: { roc: Partial<Record<ClassName, RocCurve>> }) {
  const data = resample(roc);
  return (
    <>
      <ul className="chart-legend" aria-label="Legend">
        {CLASSES.map((c) => (
          <li key={c.key}>
            <span className="key line" style={{ background: `var(--series-${c.key})` }} />
            {c.label} · AUC <strong>{roc[c.key]?.auc?.toFixed(3) ?? "–"}</strong>
          </li>
        ))}
      </ul>
      <div className="chart-box" role="img" aria-label={"ROC curves. " + CLASSES.map((c) =>
        `${c.label} AUC ${roc[c.key]?.auc?.toFixed(3) ?? "unknown"}`).join(", ")}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 24, left: 4 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="fpr" type="number" domain={[0, 1]} ticks={[0, 0.2, 0.4, 0.6, 0.8, 1]}
              tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"
              label={{ value: "False positive rate", position: "insideBottom", offset: -14, fill: "var(--text-muted)", fontSize: 12 }} />
            <YAxis domain={[0, 1]} ticks={[0, 0.2, 0.4, 0.6, 0.8, 1]} width={44}
              tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"
              label={{ value: "True positive rate", angle: -90, position: "insideLeft", offset: 10, fill: "var(--text-muted)", fontSize: 12 }} />
            <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="var(--text-muted)" strokeDasharray="4 4"
              strokeOpacity={0.6} ifOverflow="hidden" />
            <Tooltip cursor={{ stroke: "var(--text-muted)", strokeWidth: 1 }}
              content={<ChartTooltip title={(l) => `False positive rate ${Number(l).toFixed(2)}`} />} />
            {CLASSES.map((c) => (
              <Line key={c.key} dataKey={c.key} name={c.label} type="linear" dot={false} strokeWidth={2}
                stroke={`var(--series-${c.key})`} strokeDasharray={DASH[c.key]} isAnimationActive={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }} connectNulls />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
