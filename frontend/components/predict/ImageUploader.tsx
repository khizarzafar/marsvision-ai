"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import styles from "./predict.module.css";

const TYPES = ["image/jpeg", "image/png", "image/webp", "image/tiff", "image/bmp"];
const MAX_MB = 10;

/** Pick or drop one photo. Checks type and size in the browser before anything is sent. */
export default function ImageUploader({ file, onFile, disabled = false }: {
  file: File | null;
  onFile: (file: File | null) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  // A temporary blob: URL shows the chosen photo; revoke it when the file changes.
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mirrors the external blob URL
    setPreview(url);
    return () => {
      URL.revokeObjectURL(url);
      setPreview(null);
    };
  }, [file]);

  function accept(f: File | undefined) {
    if (!f) return;
    if (!TYPES.includes(f.type)) {
      setError("Please choose a JPG, PNG, WebP, TIFF or BMP image.");
      return;
    }
    if (f.size > MAX_MB * 1024 * 1024) {
      setError(`That file is ${(f.size / 1024 / 1024).toFixed(1)} MB; the limit is ${MAX_MB} MB.`);
      return;
    }
    setError(null);
    onFile(f);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (!disabled) accept(e.dataTransfer.files[0]);
  }

  return (
    <div className="stack">
      <div className={`${styles.drop} ${dragging ? styles.dropActive : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)} onDrop={onDrop}>
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- local blob preview, nothing to optimise
          <img src={preview} alt={`Preview of ${file?.name}`} className={styles.preview} />
        ) : (
          <p className="muted" style={{ margin: 0 }}>Drag a NavCam photo here, or</p>
        )}
        <div className="row" style={{ justifyContent: "center" }}>
          <button type="button" className="btn btn-sm" disabled={disabled} onClick={() => input.current?.click()}>
            {file ? "Choose another photo" : "Choose a photo"}
          </button>
          {file && (
            <button type="button" className="btn btn-sm btn-ghost" disabled={disabled} onClick={() => onFile(null)}>
              Clear
            </button>
          )}
        </div>
        {file && <span className="small muted">{file.name} · {(file.size / 1024).toFixed(0)} KB</span>}
        <input ref={input} type="file" accept={TYPES.join(",")} hidden aria-label="Photo file"
          onChange={(e) => { accept(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {error && <div className="field-error" role="alert">{error}</div>}
    </div>
  );
}
