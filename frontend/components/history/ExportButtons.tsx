"use client";

// Downloads from the separate Express export service (port 4000). The access token goes in
// the Authorization header, so a plain <a href> can't be used: we fetch the file, then hand
// the browser a temporary blob: URL to save (CSV) or open (printable report).

import { useState } from "react";
import Button from "@/components/Button";
import { getAccessToken, refreshSession } from "@/lib/api";

const EXPORT_URL = process.env.NEXT_PUBLIC_EXPORT_URL ?? "http://localhost:4000";

async function fetchExport(path: string, retried = false): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(`${EXPORT_URL}${path}`, { headers: { Authorization: `Bearer ${getAccessToken() ?? ""}` } });
  } catch {
    throw new Error("The export service is not reachable. Is it running on port 4000?");
  }
  if (res.status === 401 && !retried && (await refreshSession())) return fetchExport(path, true);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message ?? `Export failed (${res.status})`);
  }
  return res.blob();
}

export default function ExportButtons() {
  const [busy, setBusy] = useState<"csv" | "report" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: "csv" | "report") {
    setBusy(kind);
    setError(null);
    // open the tab now (inside the click), or pop-up blockers stop it after the await
    const tab = kind === "report" ? window.open("", "_blank") : null;
    try {
      const blob = await fetchExport(kind === "csv" ? "/export/history.csv" : "/export/report");
      const url = URL.createObjectURL(blob);
      if (tab) {
        tab.location.href = url;
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = `marsvision-history-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      tab?.close();
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack" style={{ alignItems: "flex-end", gap: "0.4rem" }}>
      <div className="row">
        <Button size="sm" onClick={() => run("csv")} loading={busy === "csv"}>Download CSV</Button>
        <Button size="sm" onClick={() => run("report")} loading={busy === "report"}>Printable report</Button>
      </div>
      {error && <span className="field-error" role="alert">{error}</span>}
    </div>
  );
}
