import Link from "next/link";

export default function Footer() {
  return (
    <footer className="container footer">
      <div className="row-between">
        <p className="small muted" style={{ margin: 0 }}>
          MarsVision AI — terrain segmentation of Curiosity NavCam photos. Data: AI4Mars (NASA JPL, CC BY 4.0).
        </p>
        <nav aria-label="Footer" className="row small">
          <Link href="/docs">Model docs</Link>
          <Link href="/leaderboard">Leaderboard</Link>
          <Link href="/pipeline">Pipeline</Link>
        </nav>
      </div>
    </footer>
  );
}
