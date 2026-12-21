import { webEnv } from "./env";

export interface ApiRequestOptions extends Omit<RequestInit, "headers"> {
  accessToken?: string;
  requestId?: string;
  headers?: Record<string, string>;
}

/**
 * Typed client wrapper for MediCore Core API calls.
 * Attaches Authorization Bearer token and request correlation header cleanly.
 */
export async function apiFetch<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const { accessToken, requestId, headers, ...rest } = options;
  const resolvedHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    ...(requestId ? { "X-Request-Id": requestId } : {}),
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    ...headers,
  };

  const response = await fetch(`${webEnv.apiUrl}${path}`, {
    ...rest,
    headers: resolvedHeaders,
  });

  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }

  return (await response.json()) as T;
}
