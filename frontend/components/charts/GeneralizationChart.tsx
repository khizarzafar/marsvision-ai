"use client";

// Train vs test mIoU for every model: a big gap means the model memorised its training
// photos (over-fitting) instead of learning terrain in general.

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MetricsSummaryRow } from "@/lib/types";
import ChartTooltip from "./ChartTooltip";

const SERIES = [
  { key: "train", label: "Training images", color: "var(--series-neutral)" },
  { key: "test", label: "Expert test (≥3 agree)", color: "var(--accent)" },
] as const;

export default function GeneralizationChart({ rows }: { rows: MetricsSummaryRow[] }) {
  const models = [...new Set(rows.map((r) => r.model_key))];
  const data = models.map((key) => {
    const find = (split: string) => rows.find((r) => r.model_key === key && r.split === split);
    return {
      model: (find("test_min3") ?? find("train"))?.model_name ?? key,
      train: find("train")?.miou ?? null,
      test: find("test_min3")?.miou ?? null,
    };
  }).sort((a, b) => (b.test ?? 0) - (a.test ?? 0));

  return (
    <>
      <ul className="chart-legend" aria-label="Legend">
        {SERIES.map((s) => <li key={s.key}><span className="key" style={{ background: s.color }} />{s.label}</li>)}
      </ul>
      <div className="chart-box" role="img" aria-label={"Mean IoU on training vs test images: " + data.map((d) =>
        `${d.model} train ${d.train?.toFixed(3) ?? "n/a"}, test ${d.test?.toFixed(3) ?? "n/a"}`).join("; ")}>
        <ResponsiveContainer>
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} barGap={2}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="model" interval={0} tick={{ fill: "var(--text-muted)", fontSize: 11 }} stroke="var(--border)" />
            <YAxis domain={[0, 1]} width={44} tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)" />
            <Tooltip cursor={{ fill: "var(--accent-soft)" }} content={<ChartTooltip />} />
            {SERIES.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={36}
                isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
