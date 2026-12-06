"use client";

// Confusion matrix as a heatmap of HTML cells (each cell is focusable and has a label, so
// it works with a keyboard and a screen reader, unlike a drawn image).
// Rows = what the experts said (true class), columns = what the model said.
// "Normalised" shows each row as percentages = how often each true class got each answer,
// so the diagonal is the recall of each class.

import { useState } from "react";
import { CLASSES } from "@/lib/classes";

export default function ConfusionMatrix({ matrix }: { matrix: number[][] }) {
  const [normalised, setNormalised] = useState(true);
  const rowSums = matrix.map((row) => row.reduce((a, b) => a + b, 0));
  const max = Math.max(...matrix.flat());
  const value = (i: number, j: number) =>
    normalised ? (rowSums[i] ? matrix[i][j] / rowSums[i] : 0) : matrix[i][j];
  // colour strength 0..1: share of the row, or (for counts) share of the biggest cell
  const strength = (i: number, j: number) => (normalised ? value(i, j) : max ? matrix[i][j] / max : 0);
  const show = (i: number, j: number) =>
    normalised ? `${(value(i, j) * 100).toFixed(1)}%` : compact(matrix[i][j]);

  return (
    <div className="stack">
      <div className="tabs" role="tablist" aria-label="Cell values">
        <button type="button" role="tab" className="tab" aria-selected={normalised}
          onClick={() => setNormalised(true)}>Row %</button>
        <button type="button" role="tab" className="tab" aria-selected={!normalised}
          onClick={() => setNormalised(false)}>Pixel counts</button>
      </div>
      <div className="cm" role="table" aria-label="Confusion matrix: rows are the true class, columns the predicted class"
        style={{ gridTemplateColumns: `minmax(5.5rem, auto) repeat(${CLASSES.length}, 1fr)` }}>
        <div role="row" style={{ display: "contents" }}>
          <div className="cm-head cm-axis" role="columnheader">True class (rows) · predicted (columns)</div>
          {CLASSES.map((c) => <div key={c.key} className="cm-head" role="columnheader">{c.label}</div>)}
        </div>
        {CLASSES.map((rowClass, i) => (
          <div key={rowClass.key} role="row" style={{ display: "contents" }}>
            <div className="cm-head" role="rowheader" style={{ justifyItems: "end" }}>{rowClass.label}</div>
            {CLASSES.map((colClass, j) => {
              const s = strength(i, j);
              const text = `True ${rowClass.label}, predicted ${colClass.label}: ${matrix[i][j].toLocaleString()} pixels` +
                ` (${rowSums[i] ? ((matrix[i][j] / rowSums[i]) * 100).toFixed(1) : "0"}% of true ${rowClass.label})`;
              return (
                <div key={colClass.key} role="cell" tabIndex={0} className="cm-cell" title={text} aria-label={text}
                  style={{
                    // single-hue sequential scale: surface (0) -> full accent (1)
                    background: `color-mix(in oklab, var(--accent) ${Math.round(8 + s * 92)}%, var(--surface))`,
                    color: s > 0.5 ? "var(--accent-text)" : "var(--text)",
                    boxShadow: i === j ? "inset 0 0 0 2px var(--text)" : undefined,
                  }}>
                  {show(i, j)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Outlined cells are correct answers. Darker = more pixels. Hover or focus a cell for the exact count.
      </p>
    </div>
  );
}

function compact(n: number) {
  return Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);
}
