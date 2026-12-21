export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new ApiError(400, "VALIDATION_ERROR", message, details);

export const unauthorized = (message = "Authentication is required.") =>
  new ApiError(401, "UNAUTHORIZED", message);

export const forbidden = (
  message = "You do not have permission to perform this action."
) => new ApiError(403, "FORBIDDEN", message);

export const notFound = (message = "The requested resource was not found.") =>
  new ApiError(404, "NOT_FOUND", message);

export const conflict = (message: string) =>
  new ApiError(409, "CONFLICT", message);

export const tooManyRequests = (message = "Rate limit exceeded. Try again later.") =>
  new ApiError(429, "RATE_LIMITED", message);

export const serviceUnavailable = (code: string, message: string) =>
  new ApiError(503, code, message);

export const badGateway = (code: string, message: string) =>
  new ApiError(502, code, message);
