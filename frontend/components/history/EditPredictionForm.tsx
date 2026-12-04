"use client";

import { useState, type FormEvent } from "react";
import Button from "@/components/Button";
import FormInput from "@/components/FormInput";
import { ApiError, api } from "@/lib/api";
import type { PredictionDetail, PredictionSummary } from "@/lib/types";

const TITLE_MAX = 80;
const NOTES_MAX = 1000;

/** Update (the U of CRUD): rename a saved prediction and add notes. Same limits as the API. */
export default function EditPredictionForm({ prediction, onSaved, onCancel }: {
  prediction: PredictionSummary;
  onSaved: (updated: PredictionDetail) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(prediction.title);
  const [notes, setNotes] = useState(prediction.notes ?? "");
  const [errors, setErrors] = useState<{ title?: string; notes?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const found: typeof errors = {};
    if (!title.trim()) found.title = "The title can't be empty.";
    else if (title.trim().length > TITLE_MAX) found.title = `Keep the title under ${TITLE_MAX} characters.`;
    if (notes.length > NOTES_MAX) found.notes = `Notes can be at most ${NOTES_MAX} characters.`;
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setFormError(null);
    try {
      const updated = await api<PredictionDetail>(`/predictions/${prediction.id}`, {
        method: "PUT",
        json: { title: title.trim(), notes: notes.trim() },
      });
      onSaved(updated);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      {formError && <div className="alert alert-error" role="alert" style={{ marginBottom: "1rem" }}>{formError}</div>}
      <FormInput label="Title" value={title} onChange={setTitle} error={errors.title} maxLength={TITLE_MAX + 20}
        required autoFocus />
      <FormInput label="Notes" multiline value={notes} onChange={setNotes} error={errors.notes} rows={5}
        hint={`${notes.length} / ${NOTES_MAX} characters`} />
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <Button variant="ghost" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button type="submit" variant="primary" loading={saving}>Save changes</Button>
      </div>
    </form>
  );
}
