import request from "supertest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { seed } from "../src/db/seed.js";
import { DetectionPipeline } from "../src/engine/pipeline.js";
import { createSessionMiddleware } from "../src/http/session.js";
import { createLogger } from "../src/logger.js";
import { createMetrics } from "../src/metrics.js";
import { RealtimeHub } from "../src/realtime/hub.js";
import { createMemoryRepositories } from "../src/repositories/memory.js";
import { generateAgentKey } from "../src/security/agentKeys.js";
import { DetectionService } from "../src/services/detection.js";
import { RULES_DIR } from "./helpers.js";

export const USERS = {
  admin: { email: "admin@example.com", password: "Admin-Password-2026!" },
  analyst: { email: "analyste@example.com", password: "Analyst-Password-2026!" },
  reader: { email: "lecteur@example.com", password: "Reader-Password-2026!" },
} as const;

export async function buildTestApp(env: Record<string, string> = {}) {
  const config = loadConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    RULES_DIR,
    ADMIN_EMAIL: USERS.admin.email,
    ADMIN_PASSWORD: USERS.admin.password,
    ANALYST_EMAIL: USERS.analyst.email,
    ANALYST_PASSWORD: USERS.analyst.password,
    READER_EMAIL: USERS.reader.email,
    READER_PASSWORD: USERS.reader.password,
    ...env,
  });
  const repos = createMemoryRepositories();
  const logger = createLogger("silent");
  const metrics = createMetrics();
  const hub = new RealtimeHub();
  const pipeline = new DetectionPipeline([], { defaultCooldown: 300, incidentWindow: 900, criticalThreshold: 80 });
  const detection = new DetectionService(repos, pipeline, hub, metrics, logger);
  await seed(repos, config);
  await detection.reloadRules();
  const generated = generateAgentKey();
  await repos.agentKeys.create({ name: "test", prefix: generated.prefix, keyHash: generated.hash, createdBy: null });
  const sessionMiddleware = createSessionMiddleware(config);
  const app = createApp({ config, repos, detection, hub, metrics, logger, sessionMiddleware });
  return { app, repos, hub, detection, metrics, config, sessionMiddleware, logger, agentKey: generated.key };
}

export type TestApp = Awaited<ReturnType<typeof buildTestApp>>;

export async function loginAs(app: TestApp["app"], role: keyof typeof USERS) {
  const agent = request.agent(app);
  const response = await agent.post("/api/auth/login").set("X-Requested-With", "sentinelle").send(USERS[role]);
  if (response.status !== 200) throw new Error(`login failed: ${response.status} ${JSON.stringify(response.body)}`);
  return agent;
}

export function authFailures(count: number, ip = "203.0.113.7", start = Date.now() - 60_000) {
  return Array.from({ length: count }, (_, i) => ({
    id: `bf-${ip}-${i}`,
    timestamp: new Date(start + i * 2000).toISOString(),
    source: "auth",
    host: "web-01",
    ip,
    user: "root",
    action: "login",
    status: "failure",
    raw: `Failed password for root from ${ip} port ${40000 + i} ssh2`,
  }));
}
