"use client";

// /dashboard/compare — run every loaded model on one photo and show them side by side.

import Link from "next/link";
import { useState } from "react";
import Button from "@/components/Button";
import NeuCard from "@/components/NeuCard";
import ComparisonGrid from "@/components/predict/ComparisonGrid";
import ImageUploader from "@/components/predict/ImageUploader";
import SampleGallery from "@/components/predict/SampleGallery";
import { EmptyState, ErrorState, Loader } from "@/components/StateViews";
import { ApiError, api } from "@/lib/api";
import type { PredictionDetail, Sample } from "@/lib/types";

export default function ComparePage() {
  const [tab, setTab] = useState<"gallery" | "upload">("gallery");
  const [sample, setSample] = useState<Sample | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<PredictionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const ready = tab === "gallery" ? !!sample : !!file;

  async function compare() {
    setRunning(true);
    setError(null);
    try {
      const form = new FormData();
      if (tab === "gallery" && sample) form.append("sample_id", sample.id);
      else if (file) form.append("file", file);
      setResult(await api<PredictionDetail>("/predict/compare", { method: "POST", form }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      <header className="page-header">
        <h1>Compare models</h1>
        <p>
          The same photo goes through every model the server has loaded: the final SegFormer, its
          plain-loss twin, the pretrained U-Net and the U-Net trained from scratch. Sample photos also
          show the expert labels, so you can see which model is closest.
        </p>
      </header>

      <NeuCard style={{ marginBottom: "var(--gap)" }}>
        <div className="tabs" role="tablist" aria-label="Photo source">
          <button type="button" role="tab" className="tab" aria-selected={tab === "gallery"}
            onClick={() => setTab("gallery")}>Sample gallery</button>
          <button type="button" role="tab" className="tab" aria-selected={tab === "upload"}
            onClick={() => setTab("upload")}>Upload</button>
        </div>
        <div style={{ marginTop: "1rem" }} role="tabpanel">
          {tab === "gallery"
            ? <SampleGallery selected={sample?.id ?? null} onSelect={setSample} disabled={running} />
            : <ImageUploader file={file} onFile={setFile} disabled={running} />}
        </div>
        <div className="row" style={{ marginTop: "1rem" }}>
          <Button variant="primary" onClick={compare} loading={running} disabled={!ready}>
            {running ? "Running all models…" : "Compare all models"}
          </Button>
          <span className="small muted">Takes a few seconds on the CPU. The result is saved to your history.</span>
        </div>
      </NeuCard>

      <section aria-live="polite" aria-busy={running} aria-label="Comparison result">
        {error && <ErrorState message={error} onRetry={ready ? compare : undefined} />}
        {running ? <NeuCard><Loader label="Running every model on the CPU…" /></NeuCard>
          : result ? (
            <>
              <div className="row-between" style={{ marginBottom: "1rem" }}>
                <h2 style={{ margin: 0 }}>{result.title}</h2>
                <Link className="btn btn-sm" href={`/dashboard/history/${result.id}`}>Open in history</Link>
              </div>
              <ComparisonGrid detail={result} />
            </>
          ) : !error && <EmptyState title="Pick a photo to compare" text="Results for every model appear here." />}
      </section>
    </>
  );
}
