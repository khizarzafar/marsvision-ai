"use client";

import { useState } from "react";
import Button from "@/components/Button";
import Modal from "@/components/Modal";
import { EmptyState, ErrorState, Loader } from "@/components/StateViews";
import { useApi } from "@/hooks/useApi";
import { useAuth } from "@/hooks/useAuth";
import { useDebounce } from "@/hooks/useMotion";
import { ApiError, api } from "@/lib/api";
import { dateTime } from "@/lib/classes";
import type { Page, User } from "@/lib/types";

/** Admin: list users, change role, enable/disable, delete. */
export default function UsersPanel() {
  const { user: me } = useAuth();
  const [search, setSearch] = useState("");
  const q = useDebounce(search.trim());
  const { data, error, loading, reload, setData } = useApi<Page<User>>(`/admin/users?limit=100${q ? `&q=${encodeURIComponent(q)}` : ""}`);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<User | null>(null);

  async function patch(u: User, changes: Partial<Pick<User, "role" | "is_active">>) {
    setBusyId(u.id);
    setActionError(null);
    try {
      const updated = await api<User>(`/admin/users/${u.id}`, { method: "PATCH", json: changes });
      setData((d) => d && { ...d, items: d.items.map((x) => (x.id === u.id ? { ...x, ...updated } : x)) });
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(u: User) {
    setBusyId(u.id);
    setActionError(null);
    try {
      await api<void>(`/admin/users/${u.id}`, { method: "DELETE" });
      setDeleting(null);
      reload();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "Delete failed");
      setDeleting(null);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack">
      <div className="field" style={{ maxWidth: 360, margin: 0 }}>
        <label htmlFor="user-search">Search username or email</label>
        <input id="user-search" type="search" className="input" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {actionError && <div className="alert alert-error" role="alert">{actionError}</div>}
      {loading && !data ? <Loader compact /> : error ? <ErrorState message={error.message} onRetry={reload} />
        : !data?.items.length ? <EmptyState title="No users found" /> : (
          <div className="table-wrap">
            <table className="data">
              <caption className="sr-only">Registered users</caption>
              <thead>
                <tr>
                  <th scope="col">User</th><th scope="col">Role</th><th scope="col">Status</th>
                  <th scope="col" className="num">Predictions</th><th scope="col">Joined</th>
                  <th scope="col">Last login</th><th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((u) => {
                  const self = u.id === me?.id;
                  return (
                    <tr key={u.id}>
                      <td><strong>{u.username}</strong>{self && " (you)"}<div className="small muted">{u.email}</div></td>
                      <td>
                        <select className="select" aria-label={`Role of ${u.username}`} value={u.role}
                          disabled={self || busyId === u.id}
                          onChange={(e) => patch(u, { role: e.target.value as User["role"] })}>
                          <option value="user">user</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                      <td>
                        <button type="button" className="btn btn-sm" disabled={self || busyId === u.id}
                          aria-pressed={u.is_active} onClick={() => patch(u, { is_active: !u.is_active })}
                          aria-label={`${u.is_active ? "Disable" : "Enable"} ${u.username}`}>
                          {u.is_active ? "Active" : "Disabled"}
                        </button>
                      </td>
                      <td className="num mono">{u.prediction_count ?? 0}</td>
                      <td className="small">{dateTime(u.created_at)}</td>
                      <td className="small">{u.last_login ? dateTime(u.last_login) : "never"}</td>
                      <td>
                        {!self && (
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDeleting(u)}
                            aria-label={`Delete ${u.username}`}>Delete</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      <Modal open={!!deleting} title="Delete user" onClose={() => setDeleting(null)}>
        {deleting && (
          <div className="stack">
            <p style={{ margin: 0 }}>
              Delete <strong>{deleting.username}</strong> and all of their {deleting.prediction_count ?? 0} saved
              predictions? This can&apos;t be undone.
            </p>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
              <Button variant="danger" loading={busyId === deleting.id} onClick={() => remove(deleting)}>Delete user</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
