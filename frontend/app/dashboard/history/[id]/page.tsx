"use client";

// /dashboard/history/[id] — one saved prediction. `useParams` reads the [id] part of the URL.

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import DeleteConfirm from "@/components/history/DeleteConfirm";
import EditPredictionForm from "@/components/history/EditPredictionForm";
import Modal from "@/components/Modal";
import NeuCard from "@/components/NeuCard";
import ComparisonGrid from "@/components/predict/ComparisonGrid";
import PredictionResult from "@/components/predict/PredictionResult";
import { EmptyState, ErrorState, Loader } from "@/components/StateViews";
import { useApi } from "@/hooks/useApi";
import { dateTime } from "@/lib/classes";
import type { PredictionDetail } from "@/lib/types";
import Icon from "@/components/Icon";

export default function PredictionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, error, loading, reload, setData } = useApi<PredictionDetail>(`/predictions/${id}`);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (loading && !data) return <Loader label="Loading the prediction…" />;
  if (error?.status === 404 || error?.status === 422) {
    return <EmptyState title="Prediction not found" text="It may have been deleted, or it belongs to someone else."
      action={{ label: "Back to history", href: "/dashboard/history" }} />;
  }
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return null;

  return (
    <>
      <nav aria-label="Breadcrumb" className="small" style={{ marginBottom: "0.75rem" }}>
        <Link href="/dashboard/history" className="row" style={{ gap: "0.5rem", display: "inline-flex" }}><Icon name="arrow-left" size={16} /> History</Link>
      </nav>
      <header className="page-header row-between">
        <div>
          <h1 style={{ overflowWrap: "anywhere" }}>{data.title}</h1>
          <p>
            {data.kind === "compare" ? "Model comparison" : data.model_name} · {dateTime(data.created_at)}
            {data.source === "sample" ? " · sample photo" : ` · ${data.input.filename}`} ·{" "}
            {data.input.width}×{data.input.height}px
          </p>
        </div>
        <div className="row">
          <button type="button" className="btn btn-sm" onClick={() => setEditing(true)}>Edit</button>
          <button type="button" className="btn btn-sm btn-danger" onClick={() => setDeleting(true)}>Delete</button>
        </div>
      </header>

      {data.notes && (
        <NeuCard inset style={{ marginBottom: "var(--gap)", padding: "1rem 1.25rem" }}>
          <strong>Notes</strong>
          <p style={{ whiteSpace: "pre-wrap", margin: "0.25rem 0 0" }}>{data.notes}</p>
        </NeuCard>
      )}

      {data.kind === "compare" ? <ComparisonGrid detail={data} /> : <PredictionResult detail={data} />}

      <Modal open={editing} title="Edit prediction" onClose={() => setEditing(false)}>
        <EditPredictionForm prediction={data} onCancel={() => setEditing(false)}
          onSaved={(updated) => { setData(updated); setEditing(false); }} />
      </Modal>
      <Modal open={deleting} title="Delete prediction" onClose={() => setDeleting(false)}>
        <DeleteConfirm id={data.id} title={data.title} onCancel={() => setDeleting(false)}
          onDeleted={() => router.replace("/dashboard/history")} />
      </Modal>
    </>
  );
}
