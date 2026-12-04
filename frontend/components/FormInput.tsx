"use client";

import { useId, useState, type InputHTMLAttributes } from "react";

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  hint?: React.ReactNode;
  multiline?: boolean;
  rows?: number; // textarea height when multiline
}

/**
 * Controlled input: React state owns the value (`value` + `onChange`), so the form always
 * knows what is typed and can validate it. The error is linked to the input with
 * aria-describedby so screen readers read it out.
 */
export default function FormInput({ label, value, onChange, error, hint, multiline = false, type = "text",
  id, rows, ...rest }: Props) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const [show, setShow] = useState(false);
  const isPassword = type === "password";
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined;

  return (
    <div className="field">
      <label htmlFor={inputId}>{label}</label>
      {multiline ? (
        <textarea id={inputId} className="textarea" value={value} aria-invalid={!!error} rows={rows}
          aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)}
          {...(rest as React.TextareaHTMLAttributes<HTMLTextAreaElement>)} />
      ) : (
        <div className="input-wrap">
          <input id={inputId} className="input" type={isPassword && show ? "text" : type} value={value}
            aria-invalid={!!error} aria-describedby={describedBy}
            onChange={(e) => onChange(e.target.value)} {...rest} />
          {isPassword && (
            <button type="button" className="btn btn-ghost btn-sm input-addon"
              onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}
              aria-pressed={show}>
              {show ? "Hide" : "Show"}
            </button>
          )}
        </div>
      )}
      {hint && <div id={hintId} className="field-hint">{hint}</div>}
      {error && <div id={errorId} className="field-error" role="alert">{error}</div>}
    </div>
  );
}
