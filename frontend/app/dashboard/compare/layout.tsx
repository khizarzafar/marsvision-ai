import type { Metadata } from "next";

// Only sets the browser-tab title: the page itself is a Client Component.
export const metadata: Metadata = { title: "Compare models" };

export default function CompareLayout({ children }: LayoutProps<"/dashboard/compare">) {
  return children;
}
