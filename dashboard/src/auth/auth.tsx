import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { api, ApiError } from "../api/client";
import type { SessionUser } from "../api/types";

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<SessionUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
export const meKey = ["auth", "me"] as const;
// Drop every cached query of the previous session but keep the observed "me" query alive.
const notMe = { predicate: (query: { queryKey: readonly unknown[] }) => query.queryKey[0] !== "auth" };

async function fetchMe(): Promise<SessionUser | null> {
  try {
    return (await api.get<{ user: SessionUser }>("/api/auth/me")).user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const me = useQuery({ queryKey: meKey, queryFn: fetchMe, staleTime: 60_000, retry: false });

  const login = useCallback(
    async (email: string, password: string) => {
      const { user } = await api.post<{ user: SessionUser }>("/api/auth/login", { email, password });
      client.removeQueries(notMe);
      client.setQueryData(meKey, user);
      return user;
    },
    [client],
  );

  const logout = useCallback(async () => {
    try {
      await api.post<undefined>("/api/auth/logout");
    } finally {
      client.setQueryData(meKey, null);
      client.removeQueries(notMe);
    }
  }, [client]);

  const value = useMemo<AuthContextValue>(
    () => ({ user: me.data ?? null, loading: me.isPending, login, logout }),
    [me.data, me.isPending, login, logout],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
