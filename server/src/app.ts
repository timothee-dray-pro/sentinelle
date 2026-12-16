import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { Logger } from "pino";
import type { Config } from "./config.js";
import { errorHandler, notFound } from "./http/errors.js";
import { adminRouter } from "./http/routes/admin.js";
import { alertsRouter } from "./http/routes/alerts.js";
import { authRouter } from "./http/routes/auth.js";
import { eventsRouter } from "./http/routes/events.js";
import { incidentsRouter } from "./http/routes/incidents.js";
import { rulesRouter } from "./http/routes/rules.js";
import { statsRouter } from "./http/routes/stats.js";
import type { Metrics } from "./metrics.js";
import type { RealtimeHub } from "./realtime/hub.js";
import type { Repositories } from "./repositories/types.js";
import type { DetectionService } from "./services/detection.js";

export interface AppDeps {
  config: Config;
  repos: Repositories;
  detection: DetectionService;
  hub: RealtimeHub;
  metrics: Metrics;
  logger: Logger;
  sessionMiddleware: RequestHandler;
}

export function createApp(deps: AppDeps) {
  const { config, repos, detection, hub, metrics, logger, sessionMiddleware } = deps;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers["x-request-id"];
        const id = typeof incoming === "string" && /^[\w-]{1,64}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader("X-Request-Id", id);
        return id;
      },
      autoLogging: { ignore: (req) => ["/health", "/ready", "/metrics"].includes(req.url) },
      customLogLevel: (_req, res, error) => (error || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } },
      strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true },
      crossOriginResourcePolicy: { policy: "same-origin" },
      referrerPolicy: { policy: "no-referrer" },
    }),
  );
  app.use((req, res, next) => {
    res.on("finish", () => {
      const route = req.route ? `${req.baseUrl}${(req.route as { path: string }).path}` : "unmatched";
      const status = String(res.statusCode);
      metrics.httpRequests.inc({ method: req.method, route, status });
      if (res.statusCode >= 400) metrics.httpErrors.inc({ route, status });
    });
    next();
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "server" });
  });
  app.get("/ready", async (_req, res) => {
    try {
      await repos.ping();
      res.json({ status: "ready" });
    } catch (error) {
      logger.warn({ err: error }, "not ready");
      res.status(503).json({ status: "unavailable" });
    }
  });
  app.get("/metrics", async (_req, res) => {
    res.type(metrics.registry.contentType).send(await metrics.registry.metrics());
  });

  // Agent ingestion: key-based authentication, no session, larger body limit.
  app.use("/api/events", express.json({ limit: "2mb" }), eventsRouter(repos, detection, config.EVENTS_RATE_LIMIT));

  app.use("/api", express.json({ limit: "100kb" }), sessionMiddleware);
  app.use("/api/auth", authRouter(repos, logger, config.LOGIN_RATE_LIMIT));
  app.use("/api/alerts", alertsRouter(repos));
  app.use("/api/incidents", incidentsRouter(repos, detection));
  app.use("/api/rules", rulesRouter(repos, detection, hub));
  app.use("/api/stats", statsRouter(repos));
  app.use("/api/admin", adminRouter(repos, hub));

  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}
