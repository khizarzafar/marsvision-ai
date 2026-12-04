"use client";

// Holds "who is logged in" for the whole app (React Context), so any component can call
// useAuth() instead of passing the user down through props.

import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  loginRequest,
  logoutRequest,
  onSessionChange,
  refreshSession,
  registerRequest,
} from "@/lib/api";
import type { TokenResponse, User } from "@/lib/types";

type Status = "loading" | "authenticated" | "anonymous";

export interface AuthContextValue {
  user: User | null;
  status: Status;
  login: (username: string, password: string) => Promise<User>;
  register: (email: string, username: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Every login / refresh / logout anywhere in the app ends up here.
  useEffect(() => {
    return onSessionChange((session: TokenResponse | null) => {
      if (timer.current) clearTimeout(timer.current);
      if (session) {
        setUser(session.user);
        setStatus("authenticated");
        // renew the 15-minute access token one minute before it expires
        const ms = Math.max(30, session.expires_in - 60) * 1000;
        timer.current = setTimeout(() => void refreshSession(), ms);
      } else {
        setUser(null);
        setStatus("anonymous");
      }
    });
  }, []);

  // On first load, try to restore the session from the httpOnly refresh cookie.
  useEffect(() => {
    void refreshSession();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const session = await loginRequest(username, password);
    return session.user;
  }, []);

  const register = useCallback(async (email: string, username: string, password: string) => {
    await registerRequest(email, username, password);
    const session = await loginRequest(username, password);
    return session.user;
  }, []);

  const logout = useCallback(async () => {
    await logoutRequest();
  }, []);

  // useMemo: consumers only re-render when one of these values really changes
  const value = useMemo(
    () => ({ user, status, login, register, logout }),
    [user, status, login, register, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
