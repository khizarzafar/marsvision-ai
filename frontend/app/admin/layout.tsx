import type { Metadata } from "next";
import RequireAuth from "@/components/RequireAuth";

export const metadata: Metadata = { title: "Admin" };

// /admin: login required (proxy.ts) AND the admin role (RequireAuth role="admin").
// The API checks the role again on every /admin request, so hiding the page is not
// the protection, only a convenience.
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <RequireAuth role="admin">{children}</RequireAuth>;
}
