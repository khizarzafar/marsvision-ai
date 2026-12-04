"use client";

// One tooltip style for every Recharts chart: value first (bold), series name after,
// keyed by a short stroke of the series colour.

interface Row {
  name?: string | number;
  value?: number | string | readonly (number | string)[];
  color?: string;
  dataKey?: unknown;
}

export default function ChartTooltip({ active, payload, label, title, format = (v) => v.toFixed(3) }: {
  active?: boolean;
  payload?: readonly Row[];
  label?: string | number;
  title?: (label: string | number | undefined) => string;
  format?: (v: number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <div className="tt-title">{title ? title(label) : label}</div>
      {payload.map((p) => (
        <div className="tt-row" key={String(p.dataKey ?? p.name)}>
          <span className="tt-key" style={{ background: p.color }} />
          <span className="tt-value">{typeof p.value === "number" ? format(p.value) : "–"}</span>
          <span className="tt-name">{p.name}</span>
        </div>
      ))}
    </div>
  );
}
