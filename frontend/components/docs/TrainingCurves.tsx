"use client";

// Interactive training curves from the DL experiments. The data is a JSON file bundled at
// build time (content/dl-curves.json), so the docs page stays fully static.

import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartTooltip from "@/components/charts/ChartTooltip";

export interface CurveGroup {
  series: string[];
  rows: Record<string, number | null>[];
}

const METRICS = [
  { key: "val_miou", label: "Validation mIoU", better: "higher" },
  { key: "val_loss", label: "Validation loss", better: "lower" },
  { key: "train_loss", label: "Training loss", better: "lower" },
] as const;
const COLORS = ["var(--curve-1)", "var(--curve-2)", "var(--curve-3)"];

export default function TrainingCurves({ groups }: { groups: Record<string, { title: string; data: CurveGroup }> }) {
  const keys = Object.keys(groups);
  const [group, setGroup] = useState(keys[0]);
  const [metric, setMetric] = useState<(typeof METRICS)[number]["key"]>("val_miou");
  const { data, title } = groups[group];
  const m = METRICS.find((x) => x.key === metric)!;
  const pick = (vals: number[]) => (m.better === "higher" ? Math.max(...vals) : Math.min(...vals));
  const best = data.series.map((s) => {
    const vals = data.rows.map((r) => r[`${s}|${metric}`]).filter((v): v is number => v != null);
    const value = vals.length ? pick(vals) : null;
    const epoch = data.rows.find((r) => r[`${s}|${metric}`] === value)?.epoch ?? null;
    return { series: s, value, epoch };
  });

  return (
    <div className="stack">
      <div className="row-between">
        <div className="tabs" role="tablist" aria-label="Experiment">
          {keys.map((k) => (
            <button key={k} type="button" role="tab" className="tab" aria-selected={group === k} onClick={() => setGroup(k)}>
              {groups[k].title}
            </button>
          ))}
        </div>
        <div className="field" style={{ margin: 0, minWidth: 200 }}>
          <label htmlFor="curve-metric" className="sr-only">Metric</label>
          <select id="curve-metric" className="select" value={metric} onChange={(e) => setMetric(e.target.value as typeof metric)}>
            {METRICS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </div>
      </div>
      <ul className="chart-legend" aria-label="Legend">
        {data.series.map((s, i) => (
          <li key={s}><span className="key line" style={{ background: COLORS[i] }} />{s}</li>
        ))}
      </ul>
      <div className="chart-box" role="img" aria-label={`${m.label} per epoch for ${title}. Best values are listed in the table below.`}>
        <ResponsiveContainer>
          <LineChart data={data.rows} margin={{ top: 8, right: 16, bottom: 20, left: 4 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="epoch" tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"
              label={{ value: "Epoch", position: "insideBottom", offset: -12, fill: "var(--text-muted)", fontSize: 12 }} />
            <YAxis width={48} domain={["auto", "auto"]} tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"
              tickFormatter={(v: number) => v.toFixed(2)} />
            <Tooltip cursor={{ stroke: "var(--text-muted)", strokeWidth: 1 }}
              content={<ChartTooltip title={(l) => `Epoch ${l}`} />} />
            {data.series.map((s, i) => (
              <Line key={s} dataKey={`${s}|${metric}`} name={s} stroke={COLORS[i]} strokeWidth={2} dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }} connectNulls />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="table-wrap">
        <table className="data">
          <caption className="small muted" style={{ textAlign: "left", captionSide: "top", paddingBottom: "0.5rem" }}>
            Best {m.label.toLowerCase()} ({m.better} is better)
          </caption>
          <thead><tr><th scope="col">Run</th><th scope="col" className="num">Best</th><th scope="col" className="num">At epoch</th></tr></thead>
          <tbody>
            {best.map((b, i) => (
              <tr key={b.series}>
                <th scope="row"><span className="chart-legend" style={{ display: "inline" }}>
                  <span className="key line" style={{ background: COLORS[i] }} /></span>{b.series}</th>
                <td className="num mono">{b.value?.toFixed(4) ?? "–"}</td>
                <td className="num mono">{b.epoch ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
