import { describe, expect, it } from "vitest";
import type { Rule } from "../src/domain/rule.js";
import { DetectionPipeline } from "../src/engine/pipeline.js";
import { computeScore, IpReputation, severityFromScore } from "../src/engine/scoring.js";
import { ev, loadRule, web } from "./helpers.js";

const bruteForce = await loadRule("brute-force");
const sqli = await loadRule("sql-injection");
const traversal = await loadRule("path-traversal");
const internalRequest = await loadRule("internal-request");

function pipeline(rules: Rule[], overrides: Partial<ConstructorParameters<typeof DetectionPipeline>[1]> = {}) {
  let id = 0;
  return new DetectionPipeline(rules, { defaultCooldown: 300, incidentWindow: 900, criticalThreshold: 80, makeId: () => `id${(id += 1)}`, ...overrides });
}

const burst = (start: number, count = 10, ip = "203.0.113.7") => Array.from({ length: count }, (_, i) => ev({ t: start + i, ip }));

describe("cooldown", () => {
  it("publishes one alert per cooldown window and enriches it afterwards", () => {
    const p = pipeline([bruteForce]);
    const created = burst(0).flatMap((e) => p.process(e).alertsCreated);
    expect(created).toHaveLength(1);
    const updates = burst(20).flatMap((e) => p.process(e).alertsUpdated);
    expect(updates).toHaveLength(1);
    expect(created[0]?.occurrences).toBe(2);
    expect(created[0]?.eventIds).toHaveLength(20);
    expect(created[0]?.score).toBeGreaterThan(60);
  });

  it("publishes a new alert once the cooldown is over", () => {
    const p = pipeline([bruteForce]);
    burst(0).forEach((e) => p.process(e));
    const later = burst(400).flatMap((e) => p.process(e).alertsCreated);
    expect(later).toHaveLength(1);
  });

  it("keeps different IPs apart", () => {
    const p = pipeline([bruteForce]);
    const a = burst(0, 10, "203.0.113.1").flatMap((e) => p.process(e).alertsCreated);
    const b = burst(0, 10, "203.0.113.2").flatMap((e) => p.process(e).alertsCreated);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
  });
});

describe("correlation", () => {
  it("groups alerts of several rules from one IP into one incident with a technique bonus", () => {
    const p = pipeline([sqli, traversal]);
    const first = p.process(web("/search?q=' or 1=1--", { t: 0 }));
    const second = p.process(web("/download?file=../../etc/passwd", { t: 30 }));
    expect(first.incidentsCreated).toHaveLength(1);
    expect(second.incidentsCreated).toHaveLength(0);
    const incident = second.incidentsUpdated[0];
    expect(incident?.alertCount).toBe(2);
    expect(incident?.techniques).toEqual(["T1190", "T1083"]);
    const best = Math.max(first.alertsCreated[0]?.score ?? 0, second.alertsCreated[0]?.score ?? 0);
    expect(incident?.score).toBe(Math.min(100, best + 5));
  });

  it("opens a new incident after the incident window", () => {
    const p = pipeline([{ ...sqli, cooldown: 0 }], { incidentWindow: 60 });
    const a = p.process(web("/s?q=' or 1=1", { t: 0 }));
    const b = p.process(web("/s?q=' or 2=2", { t: 120 }));
    expect(a.incidentsCreated).toHaveLength(1);
    expect(b.incidentsCreated).toHaveLength(1);
    expect(b.incidentsCreated[0]?.id).not.toBe(a.incidentsCreated[0]?.id);
  });

  it("never reopens a resolved incident, even while the alert is in cooldown", () => {
    const p = pipeline([sqli]);
    const a = p.process(web("/s?q=' or 1=1", { t: 0 }));
    const incidentId = a.incidentsCreated[0]?.id ?? "";
    p.setIncidentStatus(incidentId, "resolved");
    const b = p.process(web("/s?q=' or 2=2", { t: 10 }));
    expect(b.incidentsCreated).toHaveLength(1);
    expect(b.incidentsCreated[0]?.id).not.toBe(incidentId);
    p.setIncidentStatus("unknown", "resolved");
  });

  it("restores open incidents after a restart", () => {
    const p1 = pipeline([{ ...sqli, cooldown: 0 }]);
    const incident = p1.process(web("/s?q=' or 1=1", { t: 0 })).incidentsCreated[0];
    if (!incident) throw new Error("no incident");
    const p2 = pipeline([{ ...sqli, cooldown: 0 }]);
    p2.hydrate([structuredClone(incident), { ...structuredClone(incident), id: "closed", key: "x", status: "resolved" }]);
    expect(p2.process(web("/s?q=' or 2=2", { t: 5 })).incidentsUpdated[0]?.id).toBe(incident.id);
  });

  it("flags critical incidents from the configured threshold", () => {
    const p = pipeline([internalRequest], { criticalThreshold: 80 });
    const result = p.process(ev({ source: "app", action: "outbound_request", status: "success", meta: { dest_ip: "10.0.0.1" } }));
    expect(result.incidentsCreated[0]?.critical).toBe(true);
    expect(result.incidentsCreated[0]?.severity).toBe("critical");
  });
});

describe("scoring", () => {
  it("combines severity, repetition and reputation, capped at 100", () => {
    expect(computeScore("low", 1, 0)).toEqual({ severity: 20, occurrences: 0, reputation: 0, total: 20 });
    expect(computeScore("high", 8, 10).total).toBe(85);
    expect(computeScore("critical", 1000, 50).total).toBe(100);
  });

  it("raises IP reputation with each alert and forgets it after 24 h", () => {
    const reputation = new IpReputation();
    expect(reputation.bonus("203.0.113.1", 0)).toBe(0);
    reputation.record("203.0.113.1", "a", 0);
    reputation.record("203.0.113.1", "b", 1);
    expect(reputation.bonus("203.0.113.1", 2)).toBe(9);
    expect(reputation.bonus("203.0.113.1", 25 * 3600 * 1000)).toBe(0);
    reputation.record(null, "a", 0);
    expect(reputation.bonus(null, 0)).toBe(0);
    expect(reputation.size).toBe(1);
  });

  it("maps scores to severities", () => {
    expect(severityFromScore(85, 80)).toBe("critical");
    expect(severityFromScore(65, 80)).toBe("high");
    expect(severityFromScore(45, 80)).toBe("medium");
    expect(severityFromScore(10, 80)).toBe("low");
  });
});
