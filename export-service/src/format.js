// Pure functions that turn prediction summaries into CSV and HTML (no I/O, easy to test).

const CLASSES = [
  ["soil", "Soil"],
  ["bedrock", "Bedrock"],
  ["sand", "Sand"],
  ["big_rock", "Big rock"],
];

/**
 * One CSV cell. Quotes the value when needed, and defuses "CSV injection": a cell that
 * starts with = + - @ (or a tab / carriage return) could run as a formula when the file is
 * opened in Excel, so it gets a leading apostrophe.
 */
export function csvCell(value) {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function toCsv(items) {
  const header = ["id", "created_at", "title", "notes", "kind", "source", "model", "confidence",
    ...CLASSES.map(([k]) => `${k}_pct`), "drivability", "hazard_level"];
  const lines = [header.join(",")];
  for (const p of items) {
    lines.push([
      p.id, p.created_at, p.title, p.notes, p.kind, p.source, p.model_name,
      p.confidence?.toFixed(4),
      ...CLASSES.map(([k]) => p.class_percentages?.[k]?.toFixed(2)),
      p.hazard?.drivability?.toFixed(1), p.hazard?.hazard_level,
    ].map(csvCell).join(","));
  }
  // ﻿ (byte-order mark) makes Excel open the file as UTF-8; \r\n is the CSV standard.
  return "﻿" + lines.join("\r\n") + "\r\n";
}

/** Escape text for HTML, so a title like <script> is shown as text, never run. */
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function summarise(items) {
  const n = items.length;
  const mean = (f) => (n ? items.reduce((a, p) => a + (f(p) ?? 0), 0) / n : 0);
  const hazards = { low: 0, moderate: 0, high: 0 };
  for (const p of items) if (p.hazard?.hazard_level in hazards) hazards[p.hazard.hazard_level] += 1;
  return {
    count: n,
    meanConfidence: mean((p) => p.confidence),
    meanDrivability: mean((p) => p.hazard?.drivability),
    classMix: Object.fromEntries(CLASSES.map(([k]) => [k, mean((p) => p.class_percentages?.[k])])),
    hazards,
  };
}

export function toReportHtml(items, { username, generatedAt }) {
  const s = summarise(items);
  const e = escapeHtml;
  const rows = items.map((p) => `
      <tr>
        <td>${e(new Date(p.created_at).toISOString().slice(0, 16).replace("T", " "))}</td>
        <td>${e(p.title)}${p.notes ? `<div class="notes">${e(p.notes)}</div>` : ""}</td>
        <td>${e(p.model_name)}</td>
        <td class="num">${(p.confidence * 100).toFixed(1)}%</td>
        ${CLASSES.map(([k]) => `<td class="num">${(p.class_percentages?.[k] ?? 0).toFixed(1)}%</td>`).join("")}
        <td class="num">${(p.hazard?.drivability ?? 0).toFixed(0)}</td>
        <td><span class="lvl ${e(p.hazard?.hazard_level)}">${e(p.hazard?.hazard_level)}</span></td>
      </tr>`).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MarsVision AI — Prediction history report</title>
<style>
  body { font: 14px/1.5 system-ui, sans-serif; color: #1d2430; margin: 2rem auto; max-width: 1100px; padding: 0 1rem; }
  h1 { font-size: 1.6rem; margin: 0 0 .25rem; } .muted { color: #4b5566; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: .75rem; margin: 1.25rem 0; }
  .card { border: 1px solid #d5dae2; border-radius: 10px; padding: .75rem 1rem; }
  .card b { display: block; font-size: 1.4rem; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: .45rem .5rem; border-bottom: 1px solid #e1e5eb; vertical-align: top; }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #4b5566; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .notes { color: #4b5566; font-size: 12px; white-space: pre-wrap; }
  .lvl { font-weight: 700; } .lvl.low { color: #1d7a52; } .lvl.moderate { color: #8a5a00; } .lvl.high { color: #b42323; }
  .hint { background: #fff4e5; border-radius: 8px; padding: .5rem .75rem; }
  @media print { .hint { display: none; } body { margin: 0; } tr { break-inside: avoid; } }
</style>
</head>
<body>
  <p class="hint">Use your browser's Print command (Ctrl+P / ⌘P) to save this report as a PDF.</p>
  <h1>MarsVision AI — Prediction history report</h1>
  <p class="muted">User <strong>${e(username)}</strong> · generated ${e(generatedAt)} · ${s.count} predictions</p>
  <section class="cards" aria-label="Summary">
    <div class="card"><b>${s.count}</b>predictions</div>
    <div class="card"><b>${(s.meanConfidence * 100).toFixed(1)}%</b>mean confidence</div>
    <div class="card"><b>${s.meanDrivability.toFixed(0)}</b>mean drivability / 100</div>
    <div class="card"><b>${s.hazards.low} / ${s.hazards.moderate} / ${s.hazards.high}</b>low / moderate / high hazard</div>
    ${CLASSES.map(([k, label]) => `<div class="card"><b>${s.classMix[k].toFixed(1)}%</b>mean ${label.toLowerCase()}</div>`).join("")}
  </section>
  ${s.count ? `<table>
    <thead><tr><th>Date (UTC)</th><th>Title</th><th>Model</th><th class="num">Confidence</th>
      ${CLASSES.map(([, label]) => `<th class="num">${label}</th>`).join("")}
      <th class="num">Drivability</th><th>Hazard</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>` : "<p>No predictions yet.</p>"}
  <p class="muted" style="margin-top:1.5rem">Terrain percentages are the share of each photo the model assigned to each class.
  Drivability is a simple heuristic (sand and big-rock share), not a navigation system. Data: AI4Mars, NASA JPL, CC BY 4.0.</p>
</body>
</html>`;
}
