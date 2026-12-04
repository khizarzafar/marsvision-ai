"use client";

// /admin — admin console (CSR, admin role only). One panel per tab; only the open panel is
// mounted, so only its data is loaded.

import { useState } from "react";
import AllPredictionsPanel from "@/components/admin/AllPredictionsPanel";
import LogsPanel from "@/components/admin/LogsPanel";
import ModelsPanel from "@/components/admin/ModelsPanel";
import PipelinePanel from "@/components/admin/PipelinePanel";
import UsersPanel from "@/components/admin/UsersPanel";
import NeuCard from "@/components/NeuCard";

const TABS = [
  { key: "users", label: "Users", Panel: UsersPanel },
  { key: "models", label: "Models", Panel: ModelsPanel },
  { key: "pipeline", label: "Pipeline", Panel: PipelinePanel },
  { key: "logs", label: "Logs", Panel: LogsPanel },
  { key: "predictions", label: "All predictions", Panel: AllPredictionsPanel },
] as const;

export default function AdminPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("users");
  const current = TABS.find((t) => t.key === tab)!;

  return (
    <>
      <header className="page-header">
        <h1>Admin</h1>
        <p>Manage users, the models in memory and the data pipeline, and read the server logs.</p>
      </header>
      <div className="tabs" role="tablist" aria-label="Admin sections" style={{ marginBottom: "1.25rem" }}>
        {TABS.map((t) => (
          <button key={t.key} id={`tab-${t.key}`} type="button" role="tab" className="tab"
            aria-selected={tab === t.key} aria-controls={`panel-${t.key}`} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      <NeuCard as="section" id={`panel-${current.key}`} role="tabpanel" aria-labelledby={`tab-${current.key}`}>
        <current.Panel />
      </NeuCard>
    </>
  );
}
