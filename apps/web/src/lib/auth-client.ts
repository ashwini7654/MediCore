import { apiFetch } from "./api-client";
import type { Role } from "./types";

const ACCESS_TOKEN_KEY = "medicore_access_token";
const REFRESH_TOKEN_KEY = "medicore_refresh_token";

export interface LoginResponse {
  data: {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    user: {
      id: string;
      name: string;
      role: Role;
      department: string;
      tenantId: string;
    };
  };
}

export function getStoredAccessToken(): string | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }
  try {
    return window.sessionStorage.getItem(ACCESS_TOKEN_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function saveAuthTokens(accessToken: string, refreshToken: string) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    window.sessionStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  } catch {
    // ignore storage errors
  }
}

export function clearAuthTokens() {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    window.sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function loginWithPassword(
  email: string,
  password: string
): Promise<LoginResponse["data"]> {
  const res = await apiFetch<LoginResponse>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  saveAuthTokens(res.data.accessToken, res.data.refreshToken);
  return res.data;
}

export async function logoutSession(): Promise<void> {
  const accessToken = getStoredAccessToken();
  let refreshToken: string | undefined;
  if (typeof window !== "undefined") {
    try {
      refreshToken = window.sessionStorage.getItem(REFRESH_TOKEN_KEY) ?? undefined;
    } catch {
      refreshToken = undefined;
    }
  }
  if (accessToken) {
    await apiFetch("/api/v1/auth/logout", {
      method: "POST",
      accessToken,
      body: JSON.stringify(refreshToken ? { refreshToken } : {}),
    }).catch(() => {});
  }
  clearAuthTokens();
}
