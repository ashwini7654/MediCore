import { webEnv } from "./env";

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, "headers"> {
  accessToken?: string | null;
  requestId?: string;
  headers?: Record<string, string>;
}

/**
 * Typed client wrapper for MediCore Core API calls.
 * Sends credentials (HttpOnly cookie), Bearer token when present, and X-Request-Id.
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

  let response: Response;
  try {
    response = await fetch(`${webEnv.apiUrl}${path}`, {
      ...rest,
      credentials: "include",
      headers: resolvedHeaders,
    });
  } catch {
    throw new ApiClientError(
      0,
      "NETWORK_ERROR",
      "Unable to reach MediCore API. Ensure the backend service is running."
    );
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const errObj =
      typeof payload === "object" &&
      payload !== null &&
      "error" in payload &&
      typeof payload.error === "object" &&
      payload.error !== null
        ? (payload.error as { code?: string; message?: string })
        : undefined;
    throw new ApiClientError(
      response.status,
      errObj?.code ?? "REQUEST_FAILED",
      errObj?.message ?? `Request failed with status ${response.status}.`
    );
  }

  return payload as T;
}
