import type { Metadata } from "next";

// Only sets the browser-tab title: the page itself is a Client Component.
export const metadata: Metadata = { title: "History" };

export default function HistoryLayout({ children }: LayoutProps<"/dashboard/history">) {
  return children;
}
