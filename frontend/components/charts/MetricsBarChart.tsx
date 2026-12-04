"use client";

// Two bar charts for requirement A3 (Accuracy / Precision / Recall / F1):
//  * OverallBars  — one bar per headline score (single series, so no legend needed)
//  * PerClassBars — Precision, Recall, F1 and IoU for each terrain class (colour = class,
//                   the same colours as the masks)

import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CLASSES } from "@/lib/classes";
import type { MetricsDoc } from "@/lib/types";
import ChartTooltip from "./ChartTooltip";

const axis = { tick: { fill: "var(--text-muted)", fontSize: 12 }, stroke: "var(--border)" };
const pctTick = (v: number) => `${Math.round(v * 100)}%`;

export function OverallBars({ metrics }: { metrics: MetricsDoc }) {
  const data = [
    { name: "Pixel accuracy", value: metrics.pixel_accuracy },
    { name: "Precision (macro)", value: metrics.macro.precision },
    { name: "Recall (macro)", value: metrics.macro.recall },
    { name: "F1 (macro)", value: metrics.macro.f1 },
    { name: "Mean IoU", value: metrics.miou },
  ];
  return (
    <div className="chart-box" role="img"
      aria-label={"Overall scores: " + data.map((d) => `${d.name} ${(d.value * 100).toFixed(1)}%`).join(", ")}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 24, right: 8, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="name" {...axis} interval={0} tick={{ ...axis.tick, fontSize: 11 }} />
          <YAxis domain={[0, 1]} tickFormatter={pctTick} width={44} {...axis} />
          <Tooltip cursor={{ fill: "var(--accent-soft)" }}
            content={<ChartTooltip format={(v) => `${(v * 100).toFixed(1)}%`} />} />
          <Bar dataKey="value" name="Score" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={56}
            isAnimationActive={false}>
            <LabelList dataKey="value" position="top" formatter={(v: unknown) => `${(Number(v) * 100).toFixed(1)}%`}
              fill="var(--text)" fontSize={12} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PerClassBars({ metrics }: { metrics: MetricsDoc }) {
  const byClass = Object.fromEntries(metrics.per_class.map((p) => [p.class, p]));
  const data = (["precision", "recall", "f1", "iou"] as const).map((m) => ({
    metric: { precision: "Precision", recall: "Recall", f1: "F1", iou: "IoU" }[m],
    ...Object.fromEntries(CLASSES.map((c) => [c.key, byClass[c.key]?.[m] ?? null])),
  }));
  return (
    <>
      <ul className="chart-legend" aria-label="Legend">
        {CLASSES.map((c) => (
          <li key={c.key}><span className="key" style={{ background: `var(--series-${c.key})` }} />{c.label}</li>
        ))}
      </ul>
      <div className="chart-box" role="img" aria-label="Precision, recall, F1 and IoU per terrain class (exact values in the table below)">
        <ResponsiveContainer>
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="metric" {...axis} />
            <YAxis domain={[0, 1]} tickFormatter={pctTick} width={44} {...axis} />
            <Tooltip cursor={{ fill: "var(--accent-soft)" }}
              content={<ChartTooltip format={(v) => `${(v * 100).toFixed(1)}%`} />} />
            {CLASSES.map((c) => (
              <Bar key={c.key} dataKey={c.key} name={c.label} fill={`var(--series-${c.key})`} radius={[4, 4, 0, 0]}
                maxBarSize={28} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
