/**
 * Performance measurements documented in docs/performance.md.
 *  1. GET /api/alerts latency on a MongoDB holding 100 000 events and 5 000 alerts.
 *  2. Ingestion -> WebSocket latency (POST /api/events until `alert:new` is received).
 * Usage: MONGO_URL=mongodb://127.0.0.1:27017/sentinelle_bench npm run bench
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { io as connect } from "socket.io-client";
import { createApp } from "../app.js";
import { loadConfig } from "../config.js";
import { seed } from "../db/seed.js";
import type { Alert } from "../domain/alert.js";
import { DetectionPipeline } from "../engine/pipeline.js";
import { createSessionMiddleware } from "../http/session.js";
import { createLogger } from "../logger.js";
import { createMetrics } from "../metrics.js";
import { RealtimeHub } from "../realtime/hub.js";
import { attachSocketServer } from "../realtime/socket.js";
import { createMemoryRepositories } from "../repositories/memory.js";
import { connectMongo } from "../repositories/mongo.js";
import type { StoredEvent } from "../repositories/types.js";
import { generateAgentKey } from "../security/agentKeys.js";
import { DetectionService } from "../services/detection.js";

const EVENTS = 100_000;
const ALERTS = 5_000;
const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor((p / 100) * values.length))] ?? 0;
const severities = ["low", "medium", "high", "critical"] as const;

const mongoUrl = process.env.MONGO_URL ?? "mongodb://127.0.0.1:27017/sentinelle_bench";
const mongo = await connectMongo(mongoUrl, { eventRetentionDays: 30, alertRetentionDays: 180 });
await mongo.connection.dropDatabase();
const store = await connectMongo(mongoUrl, { eventRetentionDays: 30, alertRetentionDays: 180 });

const now = Date.now();
console.log(`seeding ${EVENTS} events and ${ALERTS} alerts...`);
for (let offset = 0; offset < EVENTS; offset += 5_000) {
  const batch: StoredEvent[] = Array.from({ length: 5_000 }, (_, i) => {
    const n = offset + i;
    return {
      id: `bench-${n}`, timestamp: new Date(now - n * 800), source: "web", host: "web-01", ip: `198.51.100.${n % 250}`,
      user: null, action: "http_request", status: n % 17 === 0 ? "404" : "200", path: `/produits/${n % 900}`,
      raw: `GET /produits/${n % 900}`, meta: { bytes: 1024 }, receivedAt: new Date(now - n * 800), agentKeyId: null,
    };
  });
  await store.events.insertMany(batch);
}
for (let n = 0; n < ALERTS; n += 1) {
  const at = new Date(now - n * 15_000);
  const alert: Alert = {
    id: `alert-${n}`, ruleId: ["brute-force", "sql-injection", "directory-scan"][n % 3] ?? "brute-force", ruleTitle: "Bench", severity: severities[n % 4] ?? "low",
    technique: "T1110", groupBy: "ip", groupKey: `203.0.113.${n % 250}`, ip: `203.0.113.${n % 250}`, user: null, host: "web-01",
    eventIds: Array.from({ length: 10 }, (_, i) => `bench-${(n * 10 + i) % EVENTS}`), occurrences: 1, firstSeen: at, lastSeen: at, triggeredAt: at,
    score: 60, scoreBreakdown: { severity: 60, occurrences: 0, reputation: 0, total: 60 }, incidentId: `inc-${n % 1000}`, createdAt: at, updatedAt: at,
  };
  await store.alerts.upsert(alert);
}

const memory = createMemoryRepositories();
const repos = { ...memory, events: store.events, alerts: store.alerts, incidents: store.incidents, ping: store.ping };
const config = loadConfig({
  NODE_ENV: "test", LOG_LEVEL: "silent", RULES_DIR: fileURLToPath(new URL("../../rules", import.meta.url)),
  ADMIN_EMAIL: "bench@example.com", ADMIN_PASSWORD: "Bench-Password-2026!", EVENTS_RATE_LIMIT: "100000",
});
await seed(repos, config);
const logger = createLogger("silent");
const hub = new RealtimeHub();
const metrics = createMetrics();
const detection = new DetectionService(repos, new DetectionPipeline([], { defaultCooldown: 0, incidentWindow: 900, criticalThreshold: 80 }), hub, metrics, logger);
await detection.reloadRules();
const key = generateAgentKey();
await repos.agentKeys.create({ name: "bench", prefix: key.prefix, keyHash: key.hash, createdBy: null });
const sessionMiddleware = createSessionMiddleware(config);
const app = createApp({ config, repos, detection, hub, metrics, logger, sessionMiddleware });
const server = createServer(app);
attachSocketServer(server, hub, sessionMiddleware, logger);
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const login = await request(url).post("/api/auth/login").set("X-Requested-With", "sentinelle").send({ email: "bench@example.com", password: "Bench-Password-2026!" });
const cookie = String(login.headers["set-cookie"]).split(";")[0] ?? "";

const scenarios: [string, string][] = [
  ["page 1, 50 alertes", "/api/alerts?limit=50"],
  ["filtre sévérité", "/api/alerts?severity=high,critical&limit=50"],
  ["filtre IP + période", `/api/alerts?ip=203.0.113.42&from=${new Date(now - 86_400_000).toISOString()}`],
  ["page 40", "/api/alerts?page=40&limit=50"],
  ["détail avec événements", "/api/alerts/alert-42"],
];
console.log("\n| Requête | p50 | p95 | max |\n|---|---|---|---|");
for (const [label, path] of scenarios) {
  const timings: number[] = [];
  for (let i = 0; i < 50; i += 1) {
    const start = performance.now();
    const response = await request(url).get(path).set("Cookie", cookie);
    timings.push(performance.now() - start);
    if (response.status !== 200) throw new Error(`${path}: ${response.status}`);
  }
  console.log(`| ${label} | ${percentile(timings, 50).toFixed(1)} ms | ${percentile(timings, 95).toFixed(1)} ms | ${Math.max(...timings).toFixed(1)} ms |`);
}

const socket = connect(url, { transports: ["websocket"], extraHeaders: { Cookie: cookie } });
await new Promise((resolve) => socket.once("hello", resolve));
const latencies: number[] = [];
for (let i = 0; i < 30; i += 1) {
  const received = new Promise<void>((resolve) => {
    const onMessage = (message: { type: string }) => {
      if (message.type === "alert:new") {
        socket.off("message", onMessage);
        resolve();
      }
    };
    socket.on("message", onMessage);
  });
  const start = performance.now();
  await request(url).post("/api/events").set("Authorization", `Bearer ${key.key}`).send({
    events: [{ id: `lat-${i}`, timestamp: new Date().toISOString(), source: "web", host: "web-01", ip: `203.0.113.${i + 1}`, action: "http_request", status: "200", path: "/download?file=../../etc/passwd", raw: "GET" }],
  });
  await received;
  latencies.push(performance.now() - start);
}
console.log(`\ningestion -> alert:new (WebSocket) : p50 ${percentile(latencies, 50).toFixed(1)} ms, p95 ${percentile(latencies, 95).toFixed(1)} ms, max ${Math.max(...latencies).toFixed(1)} ms`);
socket.close();
server.close();
await Promise.all([mongo.connection.close(), store.connection.close()]);
