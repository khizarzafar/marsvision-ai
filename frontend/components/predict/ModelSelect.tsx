"use client";

import type { ModelList } from "@/lib/types";

/** Drop-down of the loaded models. "" means "use the active model the admin picked". */
export default function ModelSelect({ models, value, onChange, disabled = false }: {
  models: ModelList;
  value: string;
  onChange: (key: string) => void;
  disabled?: boolean;
}) {
  const active = models.models.find((m) => m.key === models.active);
  return (
    <div className="field">
      <label htmlFor="model-select">Model</label>
      <select id="model-select" className="select" value={value} disabled={disabled}
        onChange={(e) => onChange(e.target.value)}>
        <option value="">Active model ({active?.display_name ?? models.active})</option>
        {models.models.map((m) => (
          <option key={m.key} value={m.key}>
            {m.display_name}{m.val_miou != null ? ` · val mIoU ${m.val_miou.toFixed(3)}` : ""}
            {m.source === "finetuned" ? " · fine-tuned" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
