"use client";

import { useState } from "react";
import Button from "@/components/Button";
import { ApiError, api } from "@/lib/api";

/** Delete (the D of CRUD), after an explicit confirmation. */
export default function DeleteConfirm({ id, title, onDeleted, onCancel }: {
  id: string;
  title: string;
  onDeleted: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api<void>(`/predictions/${id}`, { method: "DELETE" });
      onDeleted();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not delete. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <p style={{ margin: 0 }}>
        Delete <strong>{title}</strong>? Its saved images are removed too. This can&apos;t be undone.
      </p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>Keep it</Button>
        <Button variant="danger" onClick={remove} loading={busy}>Delete</Button>
      </div>
    </div>
  );
}
