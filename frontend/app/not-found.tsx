import Link from "next/link";

export default function NotFound() {
  return (
    <div className="auth-page">
      <div className="neu center" style={{ padding: "2.5rem 2rem", maxWidth: 480 }}>
        <p className="eyebrow">404</p>
        <h1>Off the map</h1>
        <p className="muted">This page doesn&apos;t exist. Maybe the rover took a wrong turn.</p>
        <Link href="/" className="btn btn-primary">Back to the start</Link>
      </div>
    </div>
  );
}
