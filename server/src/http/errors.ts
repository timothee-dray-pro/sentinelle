import type { ErrorRequestHandler, RequestHandler } from "express";
import type { Logger } from "pino";
import { z, type ZodType } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function parseOr400<T extends ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(
      400,
      "requête invalide",
      result.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message })),
    );
  }
  return result.data;
}

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: "ressource introuvable" });
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req, res, _next) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message, ...(error.details ? { details: error.details } : {}) });
      return;
    }
    const status = (error as { status?: number; type?: string }).status;
    if (status === 400 || status === 413) {
      // body-parser errors (malformed JSON, payload too large)
      res.status(status).json({ error: status === 413 ? "requête trop volumineuse" : "JSON invalide" });
      return;
    }
    logger.error({ err: error, path: req.path }, "unhandled error");
    res.status(500).json({ error: "erreur interne" });
  };
}
