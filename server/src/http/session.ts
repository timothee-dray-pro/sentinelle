import session from "express-session";
import type { RequestHandler } from "express";
import type { Config } from "../config.js";
import type { Role } from "../repositories/types.js";

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
}

declare module "express-session" {
  interface SessionData {
    user?: SessionUser;
  }
}

export const SESSION_COOKIE = "sentinelle.sid";

export function createSessionMiddleware(config: Config, store?: session.Store): RequestHandler {
  return session({
    name: SESSION_COOKIE,
    secret: config.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    ...(store ? { store } : {}),
    cookie: { httpOnly: true, sameSite: "strict", secure: config.COOKIE_SECURE, maxAge: 8 * 3600 * 1000 },
  });
}
