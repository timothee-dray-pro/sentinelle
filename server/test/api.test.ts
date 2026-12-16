import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { buildOpenApi } from "../src/http/openapi.js";
import { authFailures, buildTestApp, loginAs, USERS, type TestApp } from "./app-helpers.js";

let t: TestApp;
const CSRF = ["X-Requested-With", "sentinelle"] as const;

beforeEach(async () => {
  t = await buildTestApp();
});

async function ingest(events: unknown[], key = t.agentKey) {
  return request(t.app).post("/api/events").set("Authorization", `Bearer ${key}`).send({ events });
}

describe("supervision endpoints", () => {
  it("exposes health, readiness and Prometheus metrics", async () => {
    expect((await request(t.app).get("/health")).body).toEqual({ status: "ok", service: "server" });
    expect((await request(t.app).get("/ready")).status).toBe(200);
    await ingest(authFailures(3));
    const metrics = await request(t.app).get("/metrics");
    expect(metrics.text).toContain('sentinelle_events_received_total{source="auth"} 3');
    expect(metrics.text).toContain("sentinelle_ingestion_latency_seconds");
  });

  it("reports not ready when a store is down", async () => {
    t.repos.ping = () => Promise.reject(new Error("down"));
    expect((await request(t.app).get("/ready")).status).toBe(503);
  });

  it("sets security headers and a request id", async () => {
    const response = await request(t.app).get("/health").set("X-Request-Id", "req-123");
    expect(response.headers["x-request-id"]).toBe("req-123");
    expect(response.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(response.headers["strict-transport-security"]).toContain("max-age=31536000");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("returns JSON errors for unknown routes and malformed bodies", async () => {
    expect((await request(t.app).get("/nope")).status).toBe(404);
    const bad = await request(t.app).post("/api/auth/login").set(...CSRF).set("Content-Type", "application/json").send("{oops");
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe("JSON invalide");
  });
});

describe("authentication and roles", () => {
  it("logs in, returns the user and logs out", async () => {
    const agent = await loginAs(t.app, "analyst");
    const me = await agent.get("/api/auth/me");
    expect(me.body.user).toMatchObject({ email: USERS.analyst.email, role: "analyst" });
    expect((await agent.post("/api/auth/logout").set(...CSRF)).status).toBe(204);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });

  it("rejects bad credentials with a generic message and sets an httpOnly SameSite cookie on success", async () => {
    const wrong = await request(t.app).post("/api/auth/login").set(...CSRF).send({ email: USERS.admin.email, password: "wrong" });
    expect(wrong.status).toBe(401);
    const unknown = await request(t.app).post("/api/auth/login").set(...CSRF).send({ email: "nobody@example.com", password: "x" });
    expect(unknown.body).toEqual(wrong.body);
    const ok = await request(t.app).post("/api/auth/login").set(...CSRF).send(USERS.admin);
    const cookie = String(ok.headers["set-cookie"]);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
  });

  it("requires the CSRF header on mutations", async () => {
    const response = await request(t.app).post("/api/auth/login").send(USERS.admin);
    expect(response.status).toBe(403);
  });

  it("rate-limits login attempts", async () => {
    const limited = await buildTestApp({ LOGIN_RATE_LIMIT: "3" });
    for (let i = 0; i < 3; i += 1) await request(limited.app).post("/api/auth/login").set(...CSRF).send({ email: USERS.admin.email, password: "nope" });
    const blocked = await request(limited.app).post("/api/auth/login").set(...CSRF).send({ email: USERS.admin.email, password: "nope" });
    expect(blocked.status).toBe(429);
  });

  it("enforces roles: reader reads, analyst triages, admin configures", async () => {
    const reader = await loginAs(t.app, "reader");
    expect((await reader.get("/api/alerts")).status).toBe(200);
    expect((await reader.get("/api/rules")).status).toBe(403);
    expect((await reader.get("/api/admin/users")).status).toBe(403);
    const analyst = await loginAs(t.app, "analyst");
    expect((await analyst.get("/api/rules")).status).toBe(200);
    expect((await analyst.get("/api/admin/users")).status).toBe(403);
    expect((await request(t.app).get("/api/alerts")).status).toBe(401);
  });

  it("revokes the session of a disabled account immediately", async () => {
    const reader = await loginAs(t.app, "reader");
    const user = await t.repos.users.findByEmail(USERS.reader.email);
    await t.repos.users.update(user!.id, { disabled: true });
    expect((await reader.get("/api/alerts")).status).toBe(401);
  });

  it("answers nginx auth_request checks", async () => {
    expect((await request(t.app).get("/api/auth/check?role=analyst")).status).toBe(401);
    const reader = await loginAs(t.app, "reader");
    expect((await reader.get("/api/auth/check?role=analyst")).status).toBe(403);
    expect((await reader.get("/api/auth/check")).status).toBe(204);
    const analyst = await loginAs(t.app, "analyst");
    expect((await analyst.get("/api/auth/check?role=analyst")).status).toBe(204);
  });
});

describe("event ingestion", () => {
  it("accepts a batch, deduplicates by id and raises an alert", async () => {
    const response = await ingest(authFailures(12));
    expect(response.status).toBe(202);
    expect(response.body).toEqual({ accepted: 12, duplicates: 0 });
    expect((await ingest(authFailures(12))).body).toEqual({ accepted: 0, duplicates: 12 });
    const reader = await loginAs(t.app, "reader");
    const alerts = await reader.get("/api/alerts");
    expect(alerts.body.total).toBe(1);
    expect(alerts.body.items[0]).toMatchObject({ ruleId: "brute-force", technique: "T1110", ip: "203.0.113.7", eventCount: 10 });
  });

  it("rejects missing, malformed, unknown and revoked keys", async () => {
    expect((await request(t.app).post("/api/events").send({ events: [] })).status).toBe(401);
    expect((await ingest(authFailures(1), "snt_bad")).status).toBe(401);
    expect((await ingest(authFailures(1), `snt_AAAAAAAA_${"x".repeat(43)}`)).status).toBe(401);
    const [key] = await t.repos.agentKeys.list();
    await t.repos.agentKeys.revoke(key!.id);
    expect((await ingest(authFailures(1))).status).toBe(401);
  });

  it("validates every event against the common schema", async () => {
    const bad = await ingest([{ ...authFailures(1)[0], ip: "999.1.1.1" }]);
    expect(bad.status).toBe(400);
    expect(bad.body.details[0].path).toContain("ip");
    expect((await ingest([{ ...authFailures(1)[0], unexpected: true }])).status).toBe(400);
    expect((await ingest([])).status).toBe(400);
  });

  it("assigns an id when the agent did not send one", async () => {
    const [event] = authFailures(1);
    const { id: _id, ...withoutId } = event!;
    expect((await ingest([withoutId])).body.accepted).toBe(1);
  });
});

describe("alerts, incidents and stats", () => {
  beforeEach(async () => {
    await ingest(authFailures(10));
    await ingest([
      { id: "sq1", timestamp: new Date().toISOString(), source: "web", host: "web-01", ip: "203.0.113.7", action: "http_request", status: "500", path: "/search?q=%27%20OR%201%3D1--", raw: "GET /search" },
    ]);
  });

  it("filters alerts and shows the detail with source events, rule and incident", async () => {
    const reader = await loginAs(t.app, "reader");
    const high = await reader.get("/api/alerts?severity=high&ip=203.0.113.7&rule=sql-injection");
    expect(high.body.total).toBe(1);
    expect((await reader.get("/api/alerts?severity=low")).body.total).toBe(0);
    expect((await reader.get(`/api/alerts?from=${new Date(Date.now() + 3600_000).toISOString()}`)).body.total).toBe(0);
    expect((await reader.get("/api/alerts?severity=extreme")).status).toBe(400);
    const detail = await reader.get(`/api/alerts/${high.body.items[0].id}`);
    expect(detail.body.events[0].path).toBe("/search?q=%27%20OR%201%3D1--");
    expect(detail.body.rule).toMatchObject({ id: "sql-injection", technique: "T1190" });
    expect(detail.body.incident.alertCount).toBe(2);
    expect((await reader.get("/api/alerts/unknown")).status).toBe(404);
  });

  it("groups both alerts into one incident and lets an analyst change its status with an audit trail", async () => {
    const analyst = await loginAs(t.app, "analyst");
    const list = await analyst.get("/api/incidents?status=open");
    expect(list.body.total).toBe(1);
    const incident = list.body.items[0];
    expect(incident.techniques.sort()).toEqual(["T1110", "T1190"]);
    const detail = await analyst.get(`/api/incidents/${incident.id}`);
    expect(detail.body.alerts).toHaveLength(2);

    const patched = await analyst.patch(`/api/incidents/${incident.id}`).set(...CSRF).send({ status: "in_progress", comment: "prise en charge" });
    expect(patched.body.status).toBe("in_progress");
    expect(t.repos.audit.entries[0]).toMatchObject({ action: "incident.status_changed", actorEmail: USERS.analyst.email, details: { from: "open", to: "in_progress" } });
    expect((await analyst.patch(`/api/incidents/${incident.id}`).set(...CSRF).send({ status: "nope" })).status).toBe(400);
    expect((await analyst.patch("/api/incidents/unknown").set(...CSRF).send({ status: "resolved" })).status).toBe(404);
    expect((await analyst.get("/api/incidents/unknown")).status).toBe(404);

    const reader = await loginAs(t.app, "reader");
    expect((await reader.patch(`/api/incidents/${incident.id}`).set(...CSRF).send({ status: "resolved" })).status).toBe(403);
  });

  it("computes stats per severity, technique, hour and minute", async () => {
    const reader = await loginAs(t.app, "reader");
    const stats = await reader.get("/api/stats");
    expect(stats.body.totals).toMatchObject({ events24h: 11, alerts24h: 2, openIncidents: 1 });
    expect(stats.body.bySeverity.high).toBe(2);
    expect(stats.body.byHour).toHaveLength(24);
    expect(stats.body.eventsPerMinute).toHaveLength(60);
    expect(stats.body.eventsPerMinute.reduce((sum: number, m: { count: number }) => sum + m.count, 0)).toBe(11);
    expect(stats.body.byTechnique.map((t: { technique: string }) => t.technique).sort()).toEqual(["T1110", "T1190"]);
  });
});

describe("rules", () => {
  it("validates YAML in real time and lets an admin update a rule (audited, engine reloaded)", async () => {
    const admin = await loginAs(t.app, "admin");
    const rule = (await admin.get("/api/rules/brute-force")).body;
    const invalid = await admin.post("/api/rules/validate").set(...CSRF).send({ yaml: rule.sourceYaml.replace("threshold: 10", "threshold: -1") });
    expect(invalid.body.valid).toBe(false);
    expect(invalid.body.errors[0]).toMatchObject({ path: "threshold" });
    expect((await admin.post("/api/rules/validate").set(...CSRF).send({ yaml: rule.sourceYaml })).body).toEqual({ valid: true, errors: [] });

    const updated = await admin.put("/api/rules/brute-force").set(...CSRF).send({ yaml: rule.sourceYaml.replace("threshold: 10", "threshold: 3") });
    expect(updated.status).toBe(200);
    expect(updated.body.version).toBe(2);
    expect(t.repos.audit.entries[0]).toMatchObject({ action: "rule.updated", targetId: "brute-force" });
    await ingest(authFailures(3, "203.0.113.99"));
    expect((await admin.get("/api/alerts?ip=203.0.113.99")).body.total).toBe(1);
  });

  it("refuses invalid updates, id changes, unknown rules and non-admins", async () => {
    const admin = await loginAs(t.app, "admin");
    const { sourceYaml } = (await admin.get("/api/rules/brute-force")).body;
    expect((await admin.put("/api/rules/brute-force").set(...CSRF).send({ yaml: "id: [" })).status).toBe(400);
    expect((await admin.put("/api/rules/brute-force").set(...CSRF).send({ yaml: sourceYaml.replace("id: brute-force", "id: other") })).status).toBe(400);
    expect((await admin.put("/api/rules/unknown").set(...CSRF).send({ yaml: sourceYaml.replace("id: brute-force", "id: unknown") })).status).toBe(404);
    expect((await admin.get("/api/rules/unknown")).status).toBe(404);
    const analyst = await loginAs(t.app, "analyst");
    expect((await analyst.put("/api/rules/brute-force").set(...CSRF).send({ yaml: sourceYaml })).status).toBe(403);
  });
});

describe("administration", () => {
  it("manages users and roles", async () => {
    const admin = await loginAs(t.app, "admin");
    const created = await admin.post("/api/admin/users").set(...CSRF).send({ email: "new@example.com", displayName: "Nouveau", password: "A-long-password-123", role: "reader" });
    expect(created.status).toBe(201);
    expect(created.body.passwordHash).toBeUndefined();
    expect((await admin.post("/api/admin/users").set(...CSRF).send({ email: "new@example.com", displayName: "X", password: "A-long-password-123", role: "reader" })).status).toBe(409);
    const promoted = await admin.patch(`/api/admin/users/${created.body.id}`).set(...CSRF).send({ role: "analyst", password: "Another-password-456" });
    expect(promoted.body.role).toBe("analyst");
    expect((await admin.get("/api/admin/users")).body).toHaveLength(4);
    const me = (await admin.get("/api/auth/me")).body.user;
    expect((await admin.patch(`/api/admin/users/${me.id}`).set(...CSRF).send({ disabled: true })).status).toBe(400);
    expect((await admin.patch("/api/admin/users/unknown").set(...CSRF).send({ disabled: true })).status).toBe(404);
    const audit = await admin.get("/api/admin/audit?limit=10");
    expect(audit.body.items.map((e: { action: string }) => e.action)).toContain("user.created");
  });

  it("shows an agent key once, stores only its hash and revokes it", async () => {
    const admin = await loginAs(t.app, "admin");
    const created = await admin.post("/api/admin/agent-keys").set(...CSRF).send({ name: "agent-labo" });
    expect(created.status).toBe(201);
    expect(created.body.key).toMatch(/^snt_[A-Za-z0-9]{8}_/);
    const stored = await t.repos.agentKeys.findByPrefix(created.body.prefix);
    expect(stored?.keyHash).not.toContain(created.body.key);
    expect(JSON.stringify((await admin.get("/api/admin/agent-keys")).body)).not.toContain(created.body.key);
    expect((await ingest(authFailures(1, "203.0.113.50"), created.body.key)).status).toBe(202);
    expect((await admin.delete(`/api/admin/agent-keys/${created.body.id}`).set(...CSRF)).status).toBe(204);
    expect((await ingest(authFailures(1, "203.0.113.51"), created.body.key)).status).toBe(401);
    expect((await admin.delete("/api/admin/agent-keys/unknown").set(...CSRF)).status).toBe(404);
  });
});

describe("OpenAPI", () => {
  it("documents every REST route of the application", () => {
    const { routes } = buildOpenApi("test");
    const documented = new Set(routes.map((r) => `${r.method.toUpperCase()} ${r.path.replace(/\{(\w+)\}/g, ":$1")}`));
    const expected = [
      "POST /api/events", "GET /api/alerts", "GET /api/alerts/:id", "GET /api/incidents", "GET /api/incidents/:id", "PATCH /api/incidents/:id",
      "GET /api/rules", "GET /api/rules/:id", "PUT /api/rules/:id", "POST /api/rules/validate", "GET /api/stats", "POST /api/auth/login",
      "POST /api/auth/logout", "GET /api/auth/me", "GET /api/auth/check", "GET /api/admin/users", "POST /api/admin/users",
      "PATCH /api/admin/users/:id", "GET /api/admin/agent-keys", "POST /api/admin/agent-keys", "DELETE /api/admin/agent-keys/:id",
      "GET /api/admin/audit", "GET /health", "GET /ready", "GET /metrics",
    ];
    for (const route of expected) expect(documented, route).toContain(route);
    expect(documented.size).toBe(expected.length);
  });
});
