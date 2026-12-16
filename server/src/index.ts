import { createServer } from "node:http";
import { resolve } from "node:path";
import connectPgSimple from "connect-pg-simple";
import session from "express-session";
import pg from "pg";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { migrate } from "./db/migrate.js";
import { seed } from "./db/seed.js";
import { DetectionPipeline } from "./engine/pipeline.js";
import { createSessionMiddleware } from "./http/session.js";
import { createLogger } from "./logger.js";
import { createMetrics } from "./metrics.js";
import { RealtimeHub } from "./realtime/hub.js";
import { attachSocketServer } from "./realtime/socket.js";
import { connectMongo } from "./repositories/mongo.js";
import { PgAgentKeyRepository, PgAuditRepository, PgRuleRepository, PgUserRepository } from "./repositories/postgres.js";
import type { Repositories } from "./repositories/types.js";
import { DetectionService } from "./services/detection.js";

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);

async function main(): Promise<void> {
  const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 10 });
  await migrate(pool, resolve(config.MIGRATIONS_DIR), (message) => {
    logger.info(message);
  });
  const mongo = await connectMongo(config.MONGO_URL, {
    eventRetentionDays: config.EVENT_RETENTION_DAYS,
    alertRetentionDays: config.ALERT_RETENTION_DAYS,
  });
  const repos: Repositories = {
    events: mongo.events,
    alerts: mongo.alerts,
    incidents: mongo.incidents,
    users: new PgUserRepository(pool),
    rules: new PgRuleRepository(pool),
    agentKeys: new PgAgentKeyRepository(pool),
    audit: new PgAuditRepository(pool),
    ping: async () => {
      await Promise.all([pool.query("SELECT 1"), mongo.ping()]);
    },
  };

  if (config.sessionSecretGenerated) logger.warn("SESSION_SECRET absent : secret aléatoire généré, les sessions ne survivront pas à un redémarrage");
  const report = await seed(repos, config);
  logger.info(report, "seed done");

  const metrics = createMetrics({ defaults: true });
  const hub = new RealtimeHub();
  const pipeline = new DetectionPipeline([], {
    defaultCooldown: config.DEFAULT_COOLDOWN_SECONDS,
    incidentWindow: config.INCIDENT_WINDOW_SECONDS,
    criticalThreshold: config.CRITICAL_THRESHOLD,
  });
  const detection = new DetectionService(repos, pipeline, hub, metrics, logger);
  await detection.reloadRules();
  const hydrated = await detection.hydrate(config.INCIDENT_WINDOW_SECONDS);
  logger.info({ rules: pipeline.engine.rules.length, hydrated }, "detection pipeline ready");

  const PgStore = connectPgSimple(session);
  const sessionMiddleware = createSessionMiddleware(config, new PgStore({ pool, tableName: "session", pruneSessionInterval: 600 }));
  const app = createApp({ config, repos, detection, hub, metrics, logger, sessionMiddleware });
  const server = createServer(app);
  const io = attachSocketServer(server, hub, sessionMiddleware, logger);

  server.listen(config.PORT, config.HOST, () => {
    logger.info({ port: config.PORT }, "server listening");
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, "shutting down");
    void io.close();
    server.close(() => {
      void Promise.allSettled([pool.end(), mongo.connection.close()]).then(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => {
    shutdown("SIGTERM");
  });
  process.on("SIGINT", () => {
    shutdown("SIGINT");
  });
}

main().catch((error: unknown) => {
  logger.fatal({ err: error }, "startup failed");
  process.exit(1);
});
