/**
 * Offline replay: feeds normalized events (JSON Lines) through the real detection pipeline.
 * Usage: replay --rules <dir> --out <file.json> <events.jsonl>...
 */
import { createReadStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { eventInputSchema, toSecurityEvent, type SecurityEvent } from "../domain/event.js";
import { loadRuleFiles } from "../engine/loadRules.js";
import { DetectionPipeline } from "../engine/pipeline.js";
import type { Alert, Incident } from "../domain/alert.js";

async function readEvents(file: string): Promise<SecurityEvent[]> {
  const events: SecurityEvent[] = [];
  let line = 0;
  for await (const raw of createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity })) {
    line += 1;
    if (!raw.trim()) continue;
    const parsed = eventInputSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) throw new Error(`${file}:${line}: ${parsed.error.message}`);
    events.push(toSecurityEvent(parsed.data, () => `${file}:${line}`));
  }
  return events;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    options: { rules: { type: "string", default: "rules" }, out: { type: "string" } },
    allowPositionals: true,
  });
  if (!values.out || positionals.length === 0) throw new Error("usage: replay --rules <dir> --out <file> <events.jsonl>...");

  const ruleFiles = await loadRuleFiles(values.rules);
  const rules = ruleFiles.map((file) => file.rule);
  let sequence = 0;
  const pipeline = new DetectionPipeline(rules, {
    defaultCooldown: 300,
    incidentWindow: 900,
    criticalThreshold: 80,
    makeId: () => `r${(sequence += 1).toString().padStart(6, "0")}`,
    now: () => new Date(0),
  });

  const events = (await Promise.all(positionals.map(readEvents))).flat();
  events.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime() || a.id.localeCompare(b.id));
  const alerts = new Map<string, Alert>();
  const incidents = new Map<string, Incident>();
  for (const event of events) {
    const result = pipeline.process(event);
    for (const alert of [...result.alertsCreated, ...result.alertsUpdated]) alerts.set(alert.id, alert);
    for (const incident of [...result.incidentsCreated, ...result.incidentsUpdated]) incidents.set(incident.id, incident);
  }

  const output = {
    events: events.length,
    rules: rules.map(({ id, title, technique, severity, threshold, window }) => ({ id, title, technique, severity, threshold, window })),
    alerts: [...alerts.values()].map((alert) => ({
      id: alert.id,
      ruleId: alert.ruleId,
      technique: alert.technique,
      severity: alert.severity,
      groupKey: alert.groupKey,
      eventIds: alert.eventIds,
      occurrences: alert.occurrences,
      firstSeen: alert.firstSeen.toISOString(),
      triggeredAt: alert.triggeredAt.toISOString(),
      score: alert.score,
      incidentId: alert.incidentId,
    })),
    incidents: [...incidents.values()].map((incident) => ({
      id: incident.id,
      key: incident.key,
      score: incident.score,
      techniques: incident.techniques,
      alertCount: incident.alertCount,
      critical: incident.critical,
    })),
  };
  await writeFile(values.out, JSON.stringify(output, null, 1));
  console.error(`replay: ${events.length} events, ${output.alerts.length} alerts, ${output.incidents.length} incidents`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
