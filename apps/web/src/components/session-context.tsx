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
import { webEnv } from "@/lib/env";
import { DEFAULT_SESSIONS } from "@/lib/permissions";
import type { Role, UserSession } from "@/lib/types";
import type { StreamAssistantOptions, AssistantStreamResult } from "@/lib/assistant";

const STORAGE_KEY = "medicore_active_role";

export type AssistantStreamer = (
  options: StreamAssistantOptions
) => Promise<AssistantStreamResult>;

interface SessionContextValue {
  session: UserSession;
  setRole: (role: Role) => void;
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
  const [aiAvailable, setAiAvailable] = useState<boolean>(initialAiAvailable);

  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem(STORAGE_KEY);
      if (isValidRole(stored)) {
        setRoleState(stored);
      }
    } catch {
      // sessionStorage may be unavailable in restricted contexts
    }
  }, []);

  const setRole = useCallback((nextRole: Role) => {
    setRoleState(nextRole);
    try {
      window.sessionStorage.setItem(STORAGE_KEY, nextRole);
    } catch {
      // ignore storage errors
    }
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      session: DEFAULT_SESSIONS[role],
      setRole,
      aiAvailable,
      setAiAvailable,
      assistantStreamer,
    }),
    [role, setRole, aiAvailable, assistantStreamer]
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
