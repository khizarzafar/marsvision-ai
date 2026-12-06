"use client";

import { useState } from "react";
import { EmptyState, ErrorState, Loader } from "@/components/StateViews";
import { useApi } from "@/hooks/useApi";
import { useDebounce } from "@/hooks/useMotion";
import { dateTime, pct } from "@/lib/classes";
import type { Page, PredictionSummary } from "@/lib/types";
import Icon from "@/components/Icon";

const PAGE = 20;

/** Admin: every user's predictions (read-only overview). */
export default function AllPredictionsPanel() {
  const [username, setUsername] = useState("");
  const [page, setPage] = useState(0);
  const user = useDebounce(username.trim().toLowerCase());
  const { data, error, loading, reload } = useApi<Page<PredictionSummary>>(
    `/admin/predictions?skip=${page * PAGE}&limit=${PAGE}${user ? `&username=${encodeURIComponent(user)}` : ""}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  return (
    <div className="stack">
      <div className="field" style={{ maxWidth: 320, margin: 0 }}>
        <label htmlFor="ap-user">Filter by username</label>
        <input id="ap-user" className="input" value={username} onChange={(e) => { setUsername(e.target.value); setPage(0); }} />
      </div>
      {loading && !data ? <Loader compact /> : error ? <ErrorState message={error.message} onRetry={reload} />
        : !data?.items.length ? <EmptyState title="No predictions yet" /> : (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th scope="col">When</th><th scope="col">User</th><th scope="col">Title</th>
                    <th scope="col">Model</th><th scope="col" className="num">Confidence</th><th scope="col">Hazard</th></tr>
                </thead>
                <tbody>
                  {data.items.map((p) => (
                    <tr key={p.id}>
                      <td className="small" style={{ whiteSpace: "nowrap" }}>{dateTime(p.created_at)}</td>
                      <td>{p.username}</td>
                      <td style={{ overflowWrap: "anywhere" }}>{p.title}</td>
                      <td className="small">{p.model_name}</td>
                      <td className="num mono">{pct(p.confidence, 0)}</td>
                      <td><span className={`badge badge-${p.hazard.hazard_level}`}>{p.hazard.hazard_level}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="pager" aria-label="Prediction pages">
              <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><Icon name="arrow-left" size={16} /> Newer</button>
              <span className="small">Page {page + 1} of {pages}</span>
              <button type="button" className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Older <Icon name="arrow-right" size={16} /></button>
            </nav>
          </>
        )}
    </div>
  );
}
