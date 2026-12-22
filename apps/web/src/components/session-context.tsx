"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { apiFetch } from "@/lib/api-client";
import type {
  AssistantStreamResult,
  StreamAssistantOptions,
} from "@/lib/assistant";
import { webEnv } from "@/lib/env";
import { DEFAULT_SESSIONS } from "@/lib/permissions";
import type { Role, UserSession } from "@/lib/types";

const ROLE_STORAGE_KEY = "medicore_active_role";
const AUTH_STORAGE_KEY = "medicore_auth_session";

export interface AuthUserProfile {
  id: string;
  name: string;
  email: string;
  role: Role;
  department: string;
  phone?: string | null;
  tenantId: string;
  patientId?: string | null;
}

interface StoredAuth {
  accessToken: string;
  refreshToken: string;
  user: AuthUserProfile;
}

export type AssistantStreamer = (
  options: StreamAssistantOptions
) => Promise<AssistantStreamResult>;

interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  role?: Role;
  department?: string;
  phone?: string;
}

interface SessionContextValue {
  session: UserSession;
  user: AuthUserProfile | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  authReady: boolean;
  setRole: (role: Role) => void;
  login: (email: string, password: string) => Promise<AuthUserProfile>;
  register: (payload: RegisterPayload) => Promise<AuthUserProfile>;
  logout: () => Promise<void>;
  updateProfile: (updates: {
    name?: string;
    phone?: string;
  }) => Promise<AuthUserProfile>;
  aiAvailable: boolean;
  setAiAvailable: (available: boolean) => void;
  assistantStreamer?: AssistantStreamer;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function isValidRole(value: string | null): value is Role {
  return value !== null && value in DEFAULT_SESSIONS;
}

export interface SessionProviderProps {
  children: ReactNode;
  initialRole?: Role;
  initialAiAvailable?: boolean;
  assistantStreamer?: AssistantStreamer;
}

export function SessionProvider({
  children,
  initialRole = "doctor",
  initialAiAvailable = webEnv.aiEnabled,
  assistantStreamer,
}: SessionProviderProps) {
  const [role, setRoleState] = useState<Role>(initialRole);
  const [auth, setAuth] = useState<StoredAuth | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [aiAvailable, setAiAvailable] = useState<boolean>(initialAiAvailable);

  useEffect(() => {
    try {
      const storedRole = window.sessionStorage.getItem(ROLE_STORAGE_KEY);
      if (isValidRole(storedRole)) {
        setRoleState(storedRole);
      }

      const rawAuth = window.sessionStorage.getItem(AUTH_STORAGE_KEY);
      if (rawAuth) {
        const parsed = JSON.parse(rawAuth) as StoredAuth;
        if (parsed?.accessToken && parsed?.user?.role) {
          setAuth(parsed);
          setRoleState(parsed.user.role);
        }
      }
    } catch {
      // storage may be unavailable in restricted contexts
    } finally {
      setAuthReady(true);
    }
  }, []);

  const persistAuth = useCallback((nextAuth: StoredAuth | null) => {
    setAuth(nextAuth);
    try {
      if (nextAuth) {
        window.sessionStorage.setItem(
          AUTH_STORAGE_KEY,
          JSON.stringify(nextAuth)
        );
        window.sessionStorage.setItem(ROLE_STORAGE_KEY, nextAuth.user.role);
      } else {
        window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const setRole = useCallback((nextRole: Role) => {
    setRoleState(nextRole);
    try {
      window.sessionStorage.setItem(ROLE_STORAGE_KEY, nextRole);
    } catch {
      // ignore storage errors
    }
  }, []);

  const login = useCallback(
    async (email: string, password: string): Promise<AuthUserProfile> => {
      const res = await apiFetch<{
        data: {
          accessToken: string;
          refreshToken: string;
          user: AuthUserProfile;
        };
      }>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });

      const next: StoredAuth = {
        accessToken: res.data.accessToken,
        refreshToken: res.data.refreshToken,
        user: res.data.user,
      };
      setRoleState(res.data.user.role);
      persistAuth(next);
      return res.data.user;
    },
    [persistAuth]
  );

  const register = useCallback(
    async (payload: RegisterPayload): Promise<AuthUserProfile> => {
      const res = await apiFetch<{
        data: {
          accessToken: string;
          refreshToken: string;
          user: AuthUserProfile;
        };
      }>("/api/v1/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      const next: StoredAuth = {
        accessToken: res.data.accessToken,
        refreshToken: res.data.refreshToken,
        user: res.data.user,
      };
      setRoleState(res.data.user.role);
      persistAuth(next);
      return res.data.user;
    },
    [persistAuth]
  );

  const logout = useCallback(async () => {
    if (auth?.accessToken) {
      try {
        await apiFetch("/api/v1/auth/logout", {
          method: "POST",
          accessToken: auth.accessToken,
          body: JSON.stringify({ refreshToken: auth.refreshToken }),
        });
      } catch {
        // Proceed clearing local session even if server unreachable
      }
    }
    persistAuth(null);
  }, [auth, persistAuth]);

  const updateProfile = useCallback(
    async (updates: { name?: string; phone?: string }) => {
      if (!auth?.accessToken) {
        throw new Error("Sign in to update your profile.");
      }
      const res = await apiFetch<{ data: AuthUserProfile }>(
        "/api/v1/auth/profile",
        {
          method: "PATCH",
          accessToken: auth.accessToken,
          body: JSON.stringify(updates),
        }
      );
      persistAuth({ ...auth, user: res.data });
      return res.data;
    },
    [auth, persistAuth]
  );

  const activeSession = useMemo<UserSession>(() => {
    if (auth?.user) {
      return {
        userId: auth.user.id,
        name: auth.user.name,
        role: auth.user.role,
        department: auth.user.department,
        ...(auth.user.patientId ? { patientId: auth.user.patientId } : {}),
      };
    }
    return DEFAULT_SESSIONS[role];
  }, [auth, role]);

  const value = useMemo<SessionContextValue>(
    () => ({
      session: activeSession,
      user: auth?.user ?? null,
      accessToken: auth?.accessToken ?? null,
      isAuthenticated: Boolean(auth?.accessToken && auth?.user),
      authReady,
      setRole,
      login,
      register,
      logout,
      updateProfile,
      aiAvailable,
      setAiAvailable,
      assistantStreamer,
    }),
    [
      activeSession,
      auth,
      authReady,
      setRole,
      login,
      register,
      logout,
      updateProfile,
      aiAvailable,
      assistantStreamer,
    ]
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession must be used within a SessionProvider");
  }
  return ctx;
}
