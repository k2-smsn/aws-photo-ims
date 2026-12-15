import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../api/client.ts";
import type { Me } from "./types.ts";

// SESSION STATE
// The session itself lives in an httpOnly cookie the page cannot read, so the app asks `GET /api/auth/session` who
// is logged in. It answers 200 for a visitor too, so a logged-out page load logs no failed request. `me` is null
// for a visitor and undefined while the first answer is pending.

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
  const { me } = await api.get<{ me: Me | null }>("/auth/session");
  return me;
}
