import { randomBytes } from "node:crypto";
import { z } from "zod";
import "./domain/zod-locale.js";

/** Placeholder shipped in .env.example: refused in production. */
export const PLACEHOLDER_SESSION_SECRET = "change-me-with-at-least-32-random-characters";
const booleanFromEnv = z.enum(["true", "false", "1", "0"]).transform((value) => value === "true" || value === "1");

const configSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  HOST: z.string().default("0.0.0.0"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: z.string().default("postgres://sentinelle:sentinelle@localhost:5432/sentinelle"),
  MONGO_URL: z.string().default("mongodb://localhost:27017/sentinelle"),
  SESSION_SECRET: z.string().min(32).optional(),
  COOKIE_SECURE: booleanFromEnv.default(false),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  RULES_DIR: z.string().default("rules"),
  MIGRATIONS_DIR: z.string().default("../db/migrations"),
  INCIDENT_WINDOW_SECONDS: z.coerce.number().int().min(60).default(900),
  CRITICAL_THRESHOLD: z.coerce.number().int().min(1).max(100).default(80),
  DEFAULT_COOLDOWN_SECONDS: z.coerce.number().int().min(0).default(300),
  EVENT_RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
  ALERT_RETENTION_DAYS: z.coerce.number().int().min(1).default(180),
  LOGIN_RATE_LIMIT: z.coerce.number().int().min(1).default(10),
  EVENTS_RATE_LIMIT: z.coerce.number().int().min(1).default(600),
  ADMIN_EMAIL: z.email().optional(),
  ADMIN_PASSWORD: z.string().min(12).optional(),
  ANALYST_EMAIL: z.email().optional(),
  ANALYST_PASSWORD: z.string().min(12).optional(),
  READER_EMAIL: z.email().optional(),
  READER_PASSWORD: z.string().min(12).optional(),
  AGENT_BOOTSTRAP_KEY: z
    .string()
    .regex(/^snt_[A-Za-z0-9]{8}_[A-Za-z0-9_-]{32,}$/, "format attendu : snt_<8 caractères>_<au moins 32 caractères>")
    .optional(),
});

export type Config = Omit<z.infer<typeof configSchema>, "SESSION_SECRET"> & {
  SESSION_SECRET: string;
  /** True when no secret was provided and a random one was generated (sessions do not survive a restart). */
  sessionSecretGenerated: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // docker compose passes unset variables as empty strings: treat them as absent.
  const defined = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value !== ""));
  const parsed = configSchema.parse(defined);
  if (parsed.SESSION_SECRET === PLACEHOLDER_SESSION_SECRET && parsed.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET contient encore la valeur d'exemple de .env.example");
  }
  return {
    ...parsed,
    SESSION_SECRET: parsed.SESSION_SECRET ?? randomBytes(32).toString("hex"),
    sessionSecretGenerated: parsed.SESSION_SECRET === undefined,
  };
}
