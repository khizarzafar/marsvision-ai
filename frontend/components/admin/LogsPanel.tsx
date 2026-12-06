"use client";

import { useState } from "react";
import { EmptyState, ErrorState, Loader } from "@/components/StateViews";
import { useApi } from "@/hooks/useApi";
import { useDebounce } from "@/hooks/useMotion";
import { dateTime } from "@/lib/classes";
import type { LogEntry, Page } from "@/lib/types";
import Icon from "@/components/Icon";

const PAGE = 50;

/** Admin: every request and event the backend logged, newest first, with filters. */
export default function LogsPanel() {
  const [type, setType] = useState("");
  const [level, setLevel] = useState("");
  const [username, setUsername] = useState("");
  const [page, setPage] = useState(0);
  const user = useDebounce(username.trim().toLowerCase());
  const params = new URLSearchParams({ skip: String(page * PAGE), limit: String(PAGE) });
  if (type) params.set("type", type);
  if (level) params.set("level", level);
  if (user) params.set("username", user);
  const { data, error, loading, reload } = useApi<Page<LogEntry>>(`/admin/logs?${params}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  return (
    <div className="stack">
      <div className="filters" style={{ marginBottom: 0 }}>
        <div className="field">
          <label htmlFor="log-type">Type</label>
          <select id="log-type" className="select" value={type} onChange={(e) => { setType(e.target.value); setPage(0); }}>
            <option value="">All</option><option value="request">Requests</option><option value="event">Events</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="log-level">Level</label>
          <select id="log-level" className="select" value={level} onChange={(e) => { setLevel(e.target.value); setPage(0); }}>
            <option value="">All</option><option value="info">Info</option><option value="warning">Warning</option><option value="error">Error</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="log-user">Username</label>
          <input id="log-user" className="input" value={username} onChange={(e) => { setUsername(e.target.value); setPage(0); }} />
        </div>
        <button type="button" className="btn btn-sm" onClick={reload}>Refresh</button>
      </div>
      {loading && !data ? <Loader compact /> : error ? <ErrorState message={error.message} onRetry={reload} />
        : !data?.items.length ? <EmptyState title="No log lines match" /> : (
          <>
            <div className="table-wrap">
              <table className="data small">
                <caption className="sr-only">Server log</caption>
                <thead>
                  <tr><th scope="col">Time</th><th scope="col">Level</th><th scope="col">What</th>
                    <th scope="col">User</th><th scope="col" className="num">ms</th></tr>
                </thead>
                <tbody>
                  {data.items.map((l) => (
                    <tr key={l.id}>
                      <td style={{ whiteSpace: "nowrap" }}>{dateTime(l.ts)}</td>
                      <td><span className={`badge ${l.level === "error" ? "badge-high" : l.level === "warning" ? "badge-moderate" : ""}`}>{l.level}</span></td>
                      <td className="mono" style={{ overflowWrap: "anywhere" }}>
                        {l.type === "request" ? `${l.method} ${l.path} → ${l.status}` : l.event}
                        {l.details && Object.keys(l.details).length > 0 && (
                          <div className="muted">{JSON.stringify(l.details).slice(0, 160)}</div>
                        )}
                      </td>
                      <td>{l.username ?? (l.user_id ? `id …${l.user_id.slice(-6)}` : "–")}</td>
                      <td className="num mono">{l.duration_ms != null ? Math.round(l.duration_ms) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="pager" aria-label="Log pages">
              <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><Icon name="arrow-left" size={16} /> Newer</button>
              <span className="small">Page {page + 1} of {pages} · {data.total} lines</span>
              <button type="button" className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Older <Icon name="arrow-right" size={16} /></button>
            </nav>
          </>
        )}
    </div>
  );
}
