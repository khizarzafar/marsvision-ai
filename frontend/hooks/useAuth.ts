"use client";

import { useContext } from "react";
import { AuthContext } from "@/components/AuthProvider";

/** Custom hook: the logged-in user and the login / register / logout actions. */
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
