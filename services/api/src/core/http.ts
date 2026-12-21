import type { Request, Response } from "express";
import { z } from "zod";
import { badRequest } from "./errors.js";

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export interface PaginationParams {
  page: number;
  limit: number;
}

export function getRequestId(res: Response): string {
  return typeof res.locals.requestId === "string"
    ? res.locals.requestId
    : "unknown";
}

export function parsePagination(req: Request): PaginationParams {
  const result = paginationQuerySchema.safeParse(req.query);
  if (!result.success) {
    throw badRequest(
      "Invalid pagination parameters.",
      result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }))
    );
  }
  return result.data;
}

export function paginate<T>(items: T[], params: PaginationParams) {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / params.limit));
  const start = (params.page - 1) * params.limit;
  const data = items.slice(start, start + params.limit);

  return {
    data,
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages,
    },
  };
}

export function sendData<T>(res: Response, statusCode: number, data: T) {
  res.status(statusCode).json({
    data,
    meta: {
      requestId: getRequestId(res),
    },
  });
}

export function sendList<T>(
  res: Response,
  items: T[],
  params: PaginationParams
) {
  const { data, pagination } = paginate(items, params);
  res.status(200).json({
    data,
    meta: {
      requestId: getRequestId(res),
      pagination,
    },
  });
}
