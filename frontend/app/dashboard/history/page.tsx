"use client";

// /dashboard/history — the user's saved predictions (Read of CRUD, plus Update and Delete).
// Search, sort and filter are sent to the API as query parameters; the API does the work
// in MongoDB and returns one page at a time.

import Link from "next/link";
import { useState } from "react";
import DeleteConfirm from "@/components/history/DeleteConfirm";
import EditPredictionForm from "@/components/history/EditPredictionForm";
import ExportButtons from "@/components/history/ExportButtons";
import Modal from "@/components/Modal";
import NeuCard from "@/components/NeuCard";
import { EmptyState, ErrorState, Loader } from "@/components/StateViews";
import { useApi } from "@/hooks/useApi";
import { useDebounce } from "@/hooks/useMotion";
import { CLASSES, dateTime, pct } from "@/lib/classes";
import type { Page, PredictionSummary } from "@/lib/types";
import Icon from "@/components/Icon";

const PAGE_SIZE = 12;
const SORTS = [
  { value: "-created_at", label: "Newest first" },
  { value: "created_at", label: "Oldest first" },
  { value: "title", label: "Title A–Z" },
  { value: "-confidence", label: "Most confident" },
  { value: "confidence", label: "Least confident" },
];

export default function HistoryPage() {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("-created_at");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<PredictionSummary | null>(null);
  const [deleting, setDeleting] = useState<PredictionSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Wait until typing pauses before searching, instead of one request per key press.
  const q = useDebounce(search.trim(), 350);
  const params = new URLSearchParams({ skip: String(page * PAGE_SIZE), limit: String(PAGE_SIZE), sort });
  if (q) params.set("q", q);
  if (kind) params.set("kind", kind);
  const { data, error, loading, reload, setData } = useApi<Page<PredictionSummary>>(`/predictions?${params}`);

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const filtered = !!q || !!kind;

  return (
    <>
      <header className="page-header row-between">
        <div>
          <h1>History</h1>
          <p>Every prediction you make is saved here. Rename it, add notes, or delete it.</p>
        </div>
        <ExportButtons />
      </header>

      <div className="toolbar" role="search">
        <div className="field">
          <label htmlFor="history-search">Search titles and notes</label>
          <input id="history-search" className="input" type="search" value={search} placeholder="e.g. sand"
            onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
        </div>
        <div className="field">
          <label htmlFor="history-sort">Sort</label>
          <select id="history-sort" className="select" value={sort}
            onChange={(e) => { setSort(e.target.value); setPage(0); }}>
            {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="history-kind">Type</label>
          <select id="history-kind" className="select" value={kind}
            onChange={(e) => { setKind(e.target.value); setPage(0); }}>
            <option value="">All</option>
            <option value="single">Single model</option>
            <option value="compare">Model comparison</option>
          </select>
        </div>
      </div>

      {notice && <div className="alert alert-success" role="status" style={{ marginBottom: "1rem" }}>{notice}</div>}

      {loading && !data ? <Loader label="Loading your history…" />
        : error ? <ErrorState message={error.message} onRetry={reload} />
        : !data || data.items.length === 0 ? (
          filtered ? <EmptyState title="Nothing matches" text="Try another search word or clear the filters." />
            : <EmptyState title="No predictions yet" text="Analyse a photo and it will appear here."
                action={{ label: "Go to the workspace", href: "/dashboard" }} />
        ) : (
          <>
            <p className="small muted" aria-live="polite">
              {data.total} saved prediction{data.total === 1 ? "" : "s"}{loading ? " · updating…" : ""}
            </p>
            <ul className="card-grid">
              {data.items.map((p) => (
                <li key={p.id}>
                  <NeuCard as="article" hover className="pred-card">
                    {p.thumbnail && (
                      // eslint-disable-next-line @next/next/no-img-element -- small data-URL thumbnail
                      <img src={p.thumbnail} alt="" />
                    )}
                    <h3><Link href={`/dashboard/history/${p.id}`}>{p.title}</Link></h3>
                    <div className="row small">
                      <span className="badge">{p.kind === "compare" ? "comparison" : p.model_name}</span>
                      <span className={`badge badge-${p.hazard.hazard_level}`}>{p.hazard.hazard_level} hazard</span>
                    </div>
                    <div className="small muted">
                      {dateTime(p.created_at)} · confidence {pct(p.confidence, 0)}
                    </div>
                    <div className="small muted">
                      {CLASSES.map((c) => `${c.label} ${p.class_percentages[c.key].toFixed(0)}%`).join(" · ")}
                    </div>
                    <div className="row">
                      <button type="button" className="btn btn-sm" onClick={() => setEditing(p)}
                        aria-label={`Edit ${p.title}`}>Edit</button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDeleting(p)}
                        aria-label={`Delete ${p.title}`}>Delete</button>
                    </div>
                  </NeuCard>
                </li>
              ))}
            </ul>
            {pages > 1 && (
              <nav className="pager" aria-label="Pages">
                <button type="button" className="btn btn-sm" disabled={page === 0}
                  onClick={() => setPage((n) => n - 1)}><Icon name="arrow-left" size={16} /> Previous</button>
                <span className="small">Page {page + 1} of {pages}</span>
                <button type="button" className="btn btn-sm" disabled={page + 1 >= pages}
                  onClick={() => setPage((n) => n + 1)}>Next <Icon name="arrow-right" size={16} /></button>
              </nav>
            )}
          </>
        )}

      <Modal open={!!editing} title="Edit prediction" onClose={() => setEditing(null)}>
        {editing && (
          <EditPredictionForm prediction={editing} onCancel={() => setEditing(null)}
            onSaved={(updated) => {
              // update the one changed card in place instead of reloading the page
              setData((d) => d && { ...d, items: d.items.map((x) => x.id === updated.id
                ? { ...x, title: updated.title, notes: updated.notes, updated_at: updated.updated_at } : x) });
              setEditing(null);
              setNotice(`Saved “${updated.title}”.`);
            }} />
        )}
      </Modal>

      <Modal open={!!deleting} title="Delete prediction" onClose={() => setDeleting(null)}>
        {deleting && (
          <DeleteConfirm id={deleting.id} title={deleting.title} onCancel={() => setDeleting(null)}
            onDeleted={() => {
              setNotice(`Deleted “${deleting.title}”.`);
              setDeleting(null);
              if (data && data.items.length === 1 && page > 0) setPage((n) => n - 1);
              else reload();
            }} />
        )}
      </Modal>
    </>
  );
}
