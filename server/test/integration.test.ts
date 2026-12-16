/**
 * Integration tests against real PostgreSQL and MongoDB.
 * Enabled when TEST_DATABASE_URL and TEST_MONGO_URL are set (always in CI, see .github/workflows/ci.yml).
 */
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Alert, Incident } from "../src/domain/alert.js";
import { loadConfig } from "../src/config.js";
import { migrate } from "../src/db/migrate.js";
import { seed } from "../src/db/seed.js";
import { connectMongo } from "../src/repositories/mongo.js";
import { PgAgentKeyRepository, PgAuditRepository, PgRuleRepository, PgUserRepository } from "../src/repositories/postgres.js";
import type { Repositories } from "../src/repositories/types.js";
import { RULES_DIR } from "./helpers.js";

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const MONGO_URL = process.env.TEST_MONGO_URL;
const MIGRATIONS = fileURLToPath(new URL("../../db/migrations", import.meta.url));

describe.skipIf(!DATABASE_URL || !MONGO_URL)("integration with PostgreSQL and MongoDB", () => {
  let pool: pg.Pool;
  let mongo: Awaited<ReturnType<typeof connectMongo>>;
  let repos: Repositories;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: DATABASE_URL });
    await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    mongo = await connectMongo(MONGO_URL ?? "", { eventRetentionDays: 30, alertRetentionDays: 180 });
    await mongo.connection.dropDatabase();
    mongo = await connectMongo(MONGO_URL ?? "", { eventRetentionDays: 30, alertRetentionDays: 180 });
    repos = {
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
  });

  afterAll(async () => {
    await pool.end();
    await mongo.connection.close();
  });

  it("applies migrations once and seeds idempotently", async () => {
    expect(await migrate(pool, MIGRATIONS)).toEqual(["001_init.sql"]);
    expect(await migrate(pool, MIGRATIONS)).toEqual([]);
    const config = loadConfig({
      NODE_ENV: "test",
      RULES_DIR,
      ADMIN_EMAIL: "admin@example.com",
      ADMIN_PASSWORD: "Admin-Password-2026!",
      AGENT_BOOTSTRAP_KEY: `snt_ABCDEFGH_${"k".repeat(40)}`,
    });
    const first = await seed(repos, config);
    expect(first.users).toEqual(["admin@example.com"]);
    expect(first.agentKey).toBe(true);
    expect(first.rules).toHaveLength(7);
    expect(await seed(repos, config)).toEqual({ users: [], agentKey: false, rules: [] });
    await repos.ping();
  });

  it("stores users, rules, agent keys and audit entries in PostgreSQL", async () => {
    const user = await repos.users.create({ email: "Analyste@Example.com", displayName: "A", passwordHash: "h", role: "analyst" });
    expect((await repos.users.findByEmail("analyste@example.com"))?.id).toBe(user.id);
    expect((await repos.users.update(user.id, { role: "admin", disabled: true }))?.role).toBe("admin");
    await repos.users.touchLogin(user.id);
    expect((await repos.users.findById(user.id))?.lastLoginAt).toBeInstanceOf(Date);
    expect(await repos.users.count()).toBe(2);
    expect((await repos.users.list()).map((u) => u.email)).toContain("Analyste@Example.com");
    await expect(repos.users.create({ email: "analyste@example.com", displayName: "B", passwordHash: "h", role: "reader" })).rejects.toThrow();
    expect(await repos.users.update("00000000-0000-0000-0000-000000000000", { role: "reader" })).toBeNull();

    const rule = await repos.rules.get("brute-force");
    expect(rule?.definition.technique).toBe("T1110");
    const updated = await repos.rules.update("brute-force", { definition: { ...rule!.definition, threshold: 12 }, sourceYaml: rule!.sourceYaml, updatedBy: user.id });
    expect(updated?.version).toBe(2);
    expect((await repos.rules.list())).toHaveLength(7);
    expect(await repos.rules.update("missing", { definition: rule!.definition, sourceYaml: "", updatedBy: null })).toBeNull();

    const key = await repos.agentKeys.create({ name: "k", prefix: "ZZZZZZZZ", keyHash: "abc", createdBy: user.id });
    await repos.agentKeys.touch(key.id);
    expect((await repos.agentKeys.findByPrefix("ZZZZZZZZ"))?.lastUsedAt).toBeInstanceOf(Date);
    expect((await repos.agentKeys.revoke(key.id))?.revokedAt).toBeInstanceOf(Date);
    expect(await repos.agentKeys.count()).toBe(2);
    expect(await repos.agentKeys.list()).toHaveLength(2);

    await repos.audit.record({ actorId: user.id, actorEmail: user.email, action: "rule.updated", targetType: "rule", targetId: "brute-force", details: { toVersion: 2 } });
    const audit = await repos.audit.list(1, 10);
    expect(audit.total).toBe(1);
    expect(audit.items[0]?.details).toEqual({ toVersion: 2 });
  });

  it("stores events, alerts and incidents in MongoDB with deduplication and aggregations", async () => {
    const now = new Date();
    const event = { id: "evt-1", timestamp: now, source: "auth" as const, host: "h", ip: "203.0.113.7", user: "root", action: "login", status: "failure", path: null, raw: "r", meta: { port: 22 }, receivedAt: now, agentKeyId: null };
    expect(await repos.events.insertMany([event, { ...event, id: "evt-2" }])).toEqual(["evt-1", "evt-2"]);
    expect(await repos.events.insertMany([event, { ...event, id: "evt-3" }])).toEqual(["evt-3"]);
    expect(await repos.events.insertMany([])).toEqual([]);
    expect((await repos.events.findByIds(["evt-1", "evt-3"])).map((e) => e.id)).toEqual(["evt-1", "evt-3"]);
    expect(await repos.events.countSince(new Date(now.getTime() - 1000))).toBe(3);
    expect((await repos.events.perMinute(new Date(now.getTime() - 60_000)))[0]?.count).toBe(3);

    const alert: Alert = {
      id: "alert-1", ruleId: "brute-force", ruleTitle: "Brute force", severity: "high", technique: "T1110", groupBy: "ip", groupKey: "203.0.113.7",
      ip: "203.0.113.7", user: "root", host: "h", eventIds: ["evt-1"], occurrences: 1, firstSeen: now, lastSeen: now, triggeredAt: now,
      score: 60, scoreBreakdown: { severity: 60, occurrences: 0, reputation: 0, total: 60 }, incidentId: "inc-1", createdAt: now, updatedAt: now,
    };
    await repos.alerts.upsert(alert);
    await repos.alerts.upsert({ ...alert, occurrences: 2 });
    expect((await repos.alerts.findById("alert-1"))?.occurrences).toBe(2);
    expect(await repos.alerts.findById("missing")).toBeNull();
    const page = await repos.alerts.list({ severity: ["high"], ruleId: "brute-force", ip: "203.0.113.7", incidentId: "inc-1", from: new Date(now.getTime() - 1000), to: new Date(now.getTime() + 1000), page: 1, limit: 10 });
    expect(page.total).toBe(1);
    const stats = await repos.alerts.stats(new Date(now.getTime() - 3600_000));
    expect(stats).toMatchObject({ total: 1, bySeverity: { high: 1, low: 0 }, byTechnique: [{ technique: "T1110", count: 1 }] });

    const incident: Incident = {
      id: "inc-1", key: "203.0.113.7", title: "t", status: "open", severity: "critical", score: 85, critical: true, alertIds: ["alert-1"],
      ruleIds: ["brute-force"], techniques: ["T1110"], alertCount: 1, firstSeen: now, lastSeen: now, createdAt: now, updatedAt: now,
    };
    await repos.incidents.upsert(incident);
    await repos.incidents.upsert({ ...incident, id: "inc-2", status: "resolved" });
    expect((await repos.incidents.findById("inc-1"))?.score).toBe(85);
    expect(await repos.incidents.findById("missing")).toBeNull();
    expect((await repos.incidents.list({ status: ["open"], severity: ["critical"], ip: "203.0.113.7", page: 1, limit: 5 })).total).toBe(1);
    expect((await repos.incidents.listActive(new Date(now.getTime() - 1000))).map((i) => i.id)).toEqual(["inc-1"]);
    expect(await repos.incidents.countByStatus()).toMatchObject({ open: 1, resolved: 1, in_progress: 0 });
    expect(await repos.incidents.countCritical()).toBe(1);
  });
});
