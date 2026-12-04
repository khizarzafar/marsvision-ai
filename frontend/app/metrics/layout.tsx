import type { Metadata } from "next";
import RequireAuth from "@/components/RequireAuth";

export const metadata: Metadata = { title: "Metrics" };

// /metrics is private (proxy.ts + RequireAuth), like the dashboard.
export default function MetricsLayout({ children }: LayoutProps<"/metrics">) {
  return <RequireAuth>{children}</RequireAuth>;
}
