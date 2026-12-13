import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError } from "../api/client.ts";
import type { Me } from "./types.ts";

// SESSION STATE
// The session itself lives in an httpOnly cookie the page cannot read, so the app asks `GET /api/auth/me` who is
// logged in. `me` is null for a visitor and undefined while the first answer is pending.

export interface AuthState {
  me: Me | null | undefined;
  can: (permission: string) => boolean;
  logIn: (email: string, password: string) => Promise<Me>;
  logOut: () => Promise<void>;
  refresh: () => Promise<void>;
  setMe: (me: Me) => void;
}

export const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMeState] = useState<Me | null | undefined>(undefined);

  const refresh = useCallback(async () => {
    setMeState(await fetchMe());
  }, []);

  useEffect(() => {
    let current = true;
    fetchMe().then(
      (result) => current && setMeState(result),
      () => current && setMeState(null),
    );
    return () => {
      current = false;
    };
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      me,
      can: (permission) => Boolean(me?.permissions.includes(permission)),
      logIn: async (email, password) => {
        const result = await api.post<Me>("/auth/login", { email, password });
        setMeState(result);
        return result;
      },
      logOut: async () => {
        await api.post("/auth/logout");
        setMeState(null);
      },
      refresh,
      setMe: setMeState,
    }),
    [me, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

async function fetchMe(): Promise<Me | null> {
  try {
    return await api.get<Me>("/auth/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}
