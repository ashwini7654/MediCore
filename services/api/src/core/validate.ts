import type { NextFunction, Request, Response } from "express";
import { z, type ZodTypeAny } from "zod";
import { badRequest } from "./errors.js";

export function validateBody<T extends ZodTypeAny>(
  schema: T,
  req: Request
): z.infer<T> {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    throw badRequest(
      "Invalid request payload.",
      result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }))
    );
  }
  return result.data;
}

export function validateQuery<T extends ZodTypeAny>(
  schema: T,
  req: Request
): z.infer<T> {
  const result = schema.safeParse(req.query);
  if (!result.success) {
    throw badRequest(
      "Invalid query parameters.",
      result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }))
    );
  }
  return result.data;
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void> | void
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
