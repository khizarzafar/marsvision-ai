"use client";

// /dashboard — the workspace (client-side rendered: it is private, interactive and its data
// changes on every click, so there is nothing useful to pre-render on the server).
//
// State lives here ("lifted state") and flows down as props: the input panel changes
// `source`, the result panel only displays `result`.

import Link from "next/link";
import { useRef, useState } from "react";
import Button from "@/components/Button";
import NeuCard from "@/components/NeuCard";
import ImageUploader from "@/components/predict/ImageUploader";
import ModelSelect from "@/components/predict/ModelSelect";
import PredictionResult from "@/components/predict/PredictionResult";
import SampleGallery from "@/components/predict/SampleGallery";
import { EmptyState, ErrorState, Loader } from "@/components/StateViews";
import { useApi } from "@/hooks/useApi";
import { ApiError, api } from "@/lib/api";
import type { ModelList, PredictionDetail, Sample } from "@/lib/types";

type Source = { kind: "upload"; file: File } | { kind: "sample"; sample: Sample } | null;

export default function WorkspacePage() {
  const models = useApi<ModelList>("/models");
  const [tab, setTab] = useState<"gallery" | "upload">("gallery");
  const [source, setSource] = useState<Source>(null);
  const [modelKey, setModelKey] = useState("");
  const [result, setResult] = useState<PredictionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);

  async function analyse() {
    if (!source) return;
    setRunning(true);
    setError(null);
    try {
      let detail: PredictionDetail;
      if (source.kind === "upload") {
        const form = new FormData();
        form.append("file", source.file);
        if (modelKey) form.append("model_key", modelKey);
        detail = await api<PredictionDetail>("/predict", { method: "POST", form });
      } else {
        detail = await api<PredictionDetail>("/predict/sample", {
          method: "POST",
          json: { sample_id: source.sample.id, model_key: modelKey || null },
        });
      }
      setResult(detail);
      // move keyboard / screen-reader focus to the new result
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setRunning(false);
    }
  }

  const sourceLabel = source?.kind === "upload" ? source.file.name
    : source?.kind === "sample" ? source.sample.title : null;

  return (
    <>
      <header className="page-header">
        <h1>Workspace</h1>
        <p>
          Pick a sample photo from Curiosity&apos;s NavCam (these have expert labels to compare with) or
          upload your own. The model labels every pixel as soil, bedrock, sand or big rock.
        </p>
      </header>

      <div className="workspace">
        <NeuCard as="section" title="1 · Choose a photo" aria-label="Input">
          <div className="tabs" role="tablist" aria-label="Photo source">
            <button type="button" role="tab" className="tab" aria-selected={tab === "gallery"}
              onClick={() => setTab("gallery")}>Sample gallery</button>
            <button type="button" role="tab" className="tab" aria-selected={tab === "upload"}
              onClick={() => setTab("upload")}>Upload</button>
          </div>
          <div style={{ marginTop: "1rem" }} role="tabpanel">
            {tab === "gallery" ? (
              <SampleGallery disabled={running}
                selected={source?.kind === "sample" ? source.sample.id : null}
                onSelect={(sample) => setSource({ kind: "sample", sample })} />
            ) : (
              <ImageUploader disabled={running} file={source?.kind === "upload" ? source.file : null}
                onFile={(file) => setSource(file ? { kind: "upload", file } : null)} />
            )}
          </div>

          <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: "1.25rem 0" }} />
          <h3>2 · Analyse</h3>
          {models.loading ? <Loader compact label="Loading models…" />
            : models.error ? <ErrorState message={models.error.message} onRetry={models.reload} />
            : models.data && (
              <ModelSelect models={models.data} value={modelKey} onChange={setModelKey} disabled={running} />
            )}
          <p className="small muted">{sourceLabel ? <>Selected: <strong>{sourceLabel}</strong></> : "No photo selected yet."}</p>
          <Button variant="primary" onClick={analyse} loading={running} disabled={!source || !!models.error}>
            {running ? "Analysing on the CPU…" : "Analyse terrain"}
          </Button>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Want all models at once? Try <Link href="/dashboard/compare">Compare</Link>.
          </p>
        </NeuCard>

        <section aria-label="Result" aria-live="polite" aria-busy={running} ref={resultRef} tabIndex={-1}
          style={{ outline: "none" }}>
          {error && <ErrorState message={error} onRetry={source ? analyse : undefined} />}
          {running && !result ? (
            <NeuCard><Loader label="Running the model on the CPU (about a second)…" /></NeuCard>
          ) : result ? (
            <div className="stack" style={{ gap: "var(--gap)", opacity: running ? 0.6 : 1 }}>
              <div className="row-between">
                <h2 style={{ margin: 0 }}>{result.title}</h2>
                <Link href={`/dashboard/history/${result.id}`} className="btn btn-sm">Open in history</Link>
              </div>
              <PredictionResult detail={result} />
            </div>
          ) : !error && (
            <EmptyState title="Your result appears here"
              text="Choose a photo on the left and press “Analyse terrain”." />
          )}
        </section>
      </div>
    </>
  );
}
