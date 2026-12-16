import type { NextFunction, Request, RequestHandler, Response } from "express";
import { agentKeyMatches, parseAgentKey } from "../security/agentKeys.js";
import { roleRank, type Repositories, type Role } from "../repositories/types.js";
import { HttpError } from "./errors.js";
import type { SessionUser } from "./session.js";

declare module "express-serve-static-core" {
  interface Request {
    user?: SessionUser;
    agentKeyId?: string;
  }
}

/** Session user re-validated against the database on every request (disabled accounts lose access at once). */
export function requireRole(repos: Repositories, minimum: Role): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const sessionUser = req.session.user;
    if (!sessionUser) throw new HttpError(401, "authentification requise");
    const user = await repos.users.findById(sessionUser.id);
    if (!user || user.disabled) {
      await new Promise<void>((resolve) => {
        req.session.destroy(() => {
          resolve();
        });
      });
      throw new HttpError(401, "session expirée");
    }
    req.user = { id: user.id, email: user.email, displayName: user.displayName, role: user.role };
    req.session.user = req.user;
    if (roleRank[user.role] < roleRank[minimum]) throw new HttpError(403, "droits insuffisants");
    next();
  };
}

/**
 * CSRF defence for cookie-authenticated mutations: a custom header cannot be set cross-site without a CORS
 * preflight, which this API never grants. Combined with SameSite=Strict cookies.
 */
export const requireCsrfHeader: RequestHandler = (req, _res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method) || req.get("X-Requested-With") === "sentinelle") {
    next();
    return;
  }
  throw new HttpError(403, "en-tête X-Requested-With manquant");
};

const TOUCH_INTERVAL_MS = 60_000;

export function requireAgentKey(repos: Repositories): RequestHandler {
  return async (req, _res, next) => {
    const header = req.get("Authorization") ?? "";
    const key = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const parsed = parseAgentKey(key);
    if (!parsed) throw new HttpError(401, "clé d'agent manquante ou mal formée");
    const record = await repos.agentKeys.findByPrefix(parsed.prefix);
    if (!record || record.revokedAt || !agentKeyMatches(key, record.keyHash)) throw new HttpError(401, "clé d'agent invalide ou révoquée");
    if (!record.lastUsedAt || Date.now() - record.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
      await repos.agentKeys.touch(record.id);
    }
    req.agentKeyId = record.id;
    next();
  };
}
