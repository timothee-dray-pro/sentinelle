import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { getDummyHash, verifyPassword } from "../../security/passwords.js";
import { roleRank, roles, type Repositories, type Role } from "../../repositories/types.js";
import { requireCsrfHeader, requireRole } from "../auth.js";
import { HttpError, parseOr400 } from "../errors.js";
import { loginSchema } from "../schemas.js";
import { SESSION_COOKIE } from "../session.js";
import type { Logger } from "pino";

export function authRouter(repos: Repositories, logger: Logger, loginLimit: number): Router {
  const router = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: loginLimit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: { error: "trop de tentatives de connexion, réessayez plus tard" },
  });

  router.post("/login", limiter, requireCsrfHeader, async (req, res) => {
    const { email, password } = parseOr400(loginSchema, req.body);
    const user = await repos.users.findByEmail(email);
    const valid = await verifyPassword(user?.passwordHash ?? (await getDummyHash()), password);
    if (!user || !valid || user.disabled) {
      logger.warn({ email, ip: req.ip }, "failed login");
      throw new HttpError(401, "identifiants invalides");
    }
    await new Promise<void>((resolve, reject) => {
      req.session.regenerate((error) => {
        if (error) reject(error as Error);
        else resolve();
      });
    });
    const sessionUser = { id: user.id, email: user.email, displayName: user.displayName, role: user.role };
    req.session.user = sessionUser;
    await repos.users.touchLogin(user.id);
    res.json({ user: sessionUser });
  });

  router.post("/logout", requireCsrfHeader, async (req, res) => {
    await new Promise<void>((resolve) => {
      req.session.destroy(() => {
        resolve();
      });
    });
    res.clearCookie(SESSION_COOKIE);
    res.status(204).end();
  });

  router.get("/me", requireRole(repos, "reader"), (req, res) => {
    res.json({ user: req.user });
  });

  /** Used by nginx `auth_request` to protect the simulator behind the dashboard. */
  router.get("/check", async (req, res) => {
    const wanted = (typeof req.query.role === "string" && (roles as readonly string[]).includes(req.query.role) ? req.query.role : "reader") as Role;
    const sessionUser = req.session.user;
    const user = sessionUser ? await repos.users.findById(sessionUser.id) : null;
    if (!user || user.disabled) {
      res.status(401).end();
      return;
    }
    res.status(roleRank[user.role] >= roleRank[wanted] ? 204 : 403).end();
  });

  return router;
}
