"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import ThemeToggle from "./ThemeToggle";

const PUBLIC_LINKS = [
  { href: "/docs", label: "Model docs" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/pipeline", label: "Pipeline" },
];
const PRIVATE_LINKS = [
  { href: "/dashboard", label: "Workspace" },
  { href: "/dashboard/history", label: "History" },
  { href: "/dashboard/compare", label: "Compare" },
  { href: "/metrics", label: "Metrics" },
];

export default function Navbar() {
  const { user, status, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const links = [
    ...(user ? PRIVATE_LINKS : []),
    ...PUBLIC_LINKS,
    ...(user?.role === "admin" ? [{ href: "/admin", label: "Admin" }] : []),
  ];
  const isActive = (href: string) =>
    href === "/dashboard" ? pathname === href : pathname === href || pathname.startsWith(href + "/");

  return (
    <header className="nav-shell">
      <nav className="container nav" aria-label="Main">
        <Link href="/" className="brand" onClick={() => setOpen(false)}>
          <span className="brand-mark" aria-hidden>◐</span> MarsVision <span className="brand-ai">AI</span>
        </Link>
        <button type="button" className="btn btn-sm icon-btn nav-toggle" aria-expanded={open}
          aria-controls="nav-links" onClick={() => setOpen((o) => !o)}>
          <span aria-hidden>{open ? "✕" : "☰"}</span>
          <span className="sr-only">Menu</span>
        </button>
        <div id="nav-links" className={`nav-links ${open ? "open" : ""}`}>
          <ul>
            {links.map((l) => (
              <li key={l.href}>
                <Link href={l.href} aria-current={isActive(l.href) ? "page" : undefined}
                  className={isActive(l.href) ? "active" : ""} onClick={() => setOpen(false)}>
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
          <div className="row">
            <ThemeToggle />
            {status === "loading" ? null : user ? (
              <>
                <span className="badge nav-user" title={user.email}>
                  {user.username}{user.role === "admin" ? " · admin" : ""}
                </span>
                <button type="button" className="btn btn-sm" onClick={async () => {
                  setOpen(false);
                  await logout();
                  router.push("/login");
                }}>Log out</button>
              </>
            ) : (
              <>
                <Link href="/login" className="btn btn-sm" onClick={() => setOpen(false)}>Log in</Link>
                <Link href="/register" className="btn btn-sm btn-primary" onClick={() => setOpen(false)}>
                  Sign up
                </Link>
              </>
            )}
          </div>
        </div>
      </nav>
    </header>
  );
}
