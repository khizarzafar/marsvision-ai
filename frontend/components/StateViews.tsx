// The three states every API call can be in besides "done": loading, empty and error.

import Link from "next/link";

export function Loader({ label = "Loading…", compact = false }: { label?: string; compact?: boolean }) {
  return (
    <div role="status" aria-live="polite" className="stack"
      style={{ alignItems: "center", padding: compact ? "1rem" : "3rem 1rem" }}>
      <div className="spinner" aria-hidden />
      <span className="muted small">{label}</span>
    </div>
  );
}

export function EmptyState({ title, text, action }: {
  title: string;
  text?: string;
  action?: { label: string; href?: string; onClick?: () => void };
}) {
  return (
    <div className="neu-inset center" style={{ padding: "2.5rem 1.5rem" }}>
      <h3>{title}</h3>
      {text && <p className="muted">{text}</p>}
      {action && (action.href ? (
        <Link href={action.href} className="btn btn-primary">{action.label}</Link>
      ) : (
        <button type="button" className="btn btn-primary" onClick={action.onClick}>{action.label}</button>
      ))}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="alert alert-error row-between" role="alert">
      <span>{message}</span>
      {onRetry && <button type="button" className="btn btn-sm" onClick={onRetry}>Try again</button>}
    </div>
  );
}
