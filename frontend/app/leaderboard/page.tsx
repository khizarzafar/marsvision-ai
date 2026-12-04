// /leaderboard — ISR (Incremental Static Regeneration).
// The page is built as static HTML, then Next.js rebuilds it in the background at most once
// every 60 seconds when someone visits. Visitors always get a fast cached page, and new
// evaluation results appear within a minute without a redeploy.

import type { Metadata } from "next";
import Link from "next/link";
import NeuCard from "@/components/NeuCard";
import { EmptyState } from "@/components/StateViews";
import { dateTime, num, pct } from "@/lib/classes";
import { fetchBackend } from "@/lib/server";
import type { Leaderboard } from "@/lib/types";

export const revalidate = 60; // seconds

export const metadata: Metadata = {
  title: "Leaderboard",
  description: "Every MarsVision AI model ranked on the expert-labelled AI4Mars test photos.",
};

export default async function LeaderboardPage() {
  const result = await fetchBackend<Leaderboard>("/public/leaderboard", { revalidate });
  const rows = result.ok ? result.data.rows : [];
  const newest = rows.reduce<string | null>((a, r) => (!a || r.evaluated_at > a ? r.evaluated_at : a), null);

  return (
    <>
      <header className="page-header">
        <h1>Leaderboard</h1>
        <p>
          All models, scored by this app&apos;s own evaluation on the cleaned expert test set (pixels on
          which at least 3 experts agreed). Ranked by mean IoU. The page refreshes itself at most once a minute.
        </p>
      </header>

      {!result.ok ? (
        <div className="alert alert-warning" role="status">
          The leaderboard is temporarily unavailable ({result.error}) Please try again in a minute.
        </div>
      ) : rows.length === 0 ? (
        <EmptyState title="No results yet" text="The models have not been evaluated yet. An admin can run the evaluation." />
      ) : (
        <>
          <ol className="podium" aria-label="Top three">
            {rows.slice(0, 3).map((r, i) => (
              <li key={r.model_key} className={`neu lift podium-${i + 1}`}>
                <span className="podium-rank" aria-hidden>{["🥇", "🥈", "🥉"][i]}</span>
                <span className="sr-only">Rank {i + 1}: </span>
                <strong>{r.model_name}</strong>
                <span className="podium-score mono">{num(r.miou)}</span>
                <span className="small muted">mean IoU</span>
              </li>
            ))}
          </ol>

          <NeuCard style={{ marginTop: "var(--gap)" }}>
            <div className="table-wrap">
              <table className="data">
                <caption className="sr-only">All models ranked by mean IoU on the expert test set</caption>
                <thead>
                  <tr>
                    <th scope="col">#</th><th scope="col">Model</th>
                    <th scope="col" className="num">mIoU</th><th scope="col" className="num">Pixel acc.</th>
                    <th scope="col" className="num">Precision</th><th scope="col" className="num">Recall</th>
                    <th scope="col" className="num">F1</th><th scope="col" className="num">Big-rock IoU</th>
                    <th scope="col" className="num">Train mIoU</th><th scope="col" className="num">s / image</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.model_key}>
                      <td>{i + 1}</td>
                      <th scope="row">{r.model_name}<div className="small muted mono">v {r.model_version}</div></th>
                      <td className="num mono"><strong>{num(r.miou)}</strong></td>
                      <td className="num mono">{pct(r.pixel_accuracy)}</td>
                      <td className="num mono">{pct(r.macro_precision)}</td>
                      <td className="num mono">{pct(r.macro_recall)}</td>
                      <td className="num mono">{pct(r.macro_f1)}</td>
                      <td className="num mono">{num(r.big_rock_iou)}</td>
                      <td className="num mono">{num(r.train_miou)}</td>
                      <td className="num mono">{r.seconds_per_image?.toFixed(3) ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="small muted" style={{ marginBottom: 0 }}>
              {rows[0].n_images} test images · last evaluation {newest ? dateTime(newest) : "–"} (server time) ·
              page generated {new Date().toISOString().slice(0, 16).replace("T", " ")} UTC.{" "}
              <Link href="/metrics">Full charts</Link> need an account.
            </p>
          </NeuCard>
        </>
      )}
    </>
  );
}
