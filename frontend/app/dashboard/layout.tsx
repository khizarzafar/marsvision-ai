// Every page under /dashboard is private: proxy.ts sends visitors with no session cookie
// to /login, and RequireAuth (client) handles an expired session.

import type { Metadata } from "next";
import RequireAuth from "@/components/RequireAuth";

// A title template only reaches the next level down, so this layout passes the root's
// template on to /dashboard/history and /dashboard/compare.
export const metadata: Metadata = {
  title: { default: "Workspace", template: "%s · MarsVision AI" },
};

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return <RequireAuth>{children}</RequireAuth>;
}
