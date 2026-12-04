"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Loader } from "./StateViews";

/**
 * Client-side guard for private pages. proxy.ts already redirects visitors without a
 * session cookie before the page loads; this second check handles an expired or revoked
 * session, and `role="admin"` blocks normal users from admin pages.
 * (The real protection is the API: without a valid token it answers 401 / 403.)
 */
export default function RequireAuth({ children, role }: { children: React.ReactNode; role?: "admin" }) {
  const { user, status } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === "anonymous") router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [status, router, pathname]);

  if (status !== "authenticated" || !user) return <Loader label="Checking your session…" />;
  if (role && user.role !== role) {
    return (
      <div className="alert alert-error" role="alert">
        This page is for administrators only.
      </div>
    );
  }
  return <>{children}</>;
}
