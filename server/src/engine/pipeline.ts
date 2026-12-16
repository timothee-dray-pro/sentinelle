import { randomUUID } from "node:crypto";
import { closedStatuses, type Alert, type Incident, type IncidentStatus } from "../domain/alert.js";
import type { SecurityEvent } from "../domain/event.js";
import { severityRank, type Rule, type Severity } from "../domain/rule.js";
import { RuleEngine, type Detection } from "./engine.js";
import { computeScore, IpReputation, severityFromScore } from "./scoring.js";

export interface PipelineOptions {
  /** Cooldown applied when a rule does not define its own (seconds). */
  defaultCooldown: number;
  /** An open incident absorbs new alerts from the same IP if its last signal is more recent than this (seconds). */
  incidentWindow: number;
  /** Incident score from which an incident is flagged critical. */
  criticalThreshold: number;
  makeId?: () => string;
  now?: () => Date;
}

export interface PipelineResult {
  alertsCreated: Alert[];
  alertsUpdated: Alert[];
  incidentsCreated: Incident[];
  incidentsUpdated: Incident[];
}

const MAX_EVENT_IDS = 500;

const emptyResult = (): PipelineResult => ({ alertsCreated: [], alertsUpdated: [], incidentsCreated: [], incidentsUpdated: [] });

/**
 * Detection pipeline: rules -> cooldown (noise suppression) -> scoring -> correlation into incidents.
 * Pure and synchronous: used as-is by the live server and by the offline replay (evaluation).
 */
export class DetectionPipeline {
  readonly engine: RuleEngine;
  private readonly reputation = new IpReputation();
  private readonly cooldowns = new Map<string, { alert: Alert; until: number }>();
  private readonly activeIncidents = new Map<string, Incident>();
  private readonly incidentsById = new Map<string, Incident>();
  private readonly bestAlertScore = new Map<string, number>();
  private readonly makeId: () => string;
  private readonly now: () => Date;

  constructor(
    rules: Rule[],
    private readonly options: PipelineOptions,
  ) {
    this.engine = new RuleEngine(rules);
    this.makeId = options.makeId ?? randomUUID;
    this.now = options.now ?? (() => new Date());
  }

  setRules(rules: Rule[]): void {
    this.engine.setRules(rules);
  }

  process(event: SecurityEvent): PipelineResult {
    const result = emptyResult();
    for (const detection of this.engine.process(event)) this.handle(detection, result);
    return result;
  }

  private handle(detection: Detection, result: PipelineResult): void {
    const { rule, groupKey, trigger } = detection;
    const at = trigger.timestamp.getTime();
    const cooldownKey = `${rule.id}|${groupKey}`;
    const cooldown = this.cooldowns.get(cooldownKey);
    const ip = rule.group_by === "ip" ? groupKey : trigger.ip;

    const cooldownIncident = cooldown ? this.incidentsById.get(cooldown.alert.incidentId) : undefined;
    const incidentStillOpen = !cooldownIncident || !closedStatuses.has(cooldownIncident.status);
    if (cooldown && at < cooldown.until && incidentStillOpen) {
      // Same rule, same key, still in cooldown: enrich the published alert instead of publishing a new one.
      const alert = cooldown.alert;
      alert.occurrences += 1;
      alert.eventIds = mergeIds(alert.eventIds, detection.events);
      alert.lastSeen = maxDate(alert.lastSeen, trigger.timestamp);
      alert.scoreBreakdown = computeScore(alert.severity, alert.occurrences, alert.scoreBreakdown.reputation);
      alert.score = alert.scoreBreakdown.total;
      alert.updatedAt = this.now();
      pushUnique(result.alertsUpdated, alert);
      if (cooldownIncident) {
        this.refreshIncident(cooldownIncident, alert);
        if (!result.incidentsCreated.includes(cooldownIncident)) pushUnique(result.incidentsUpdated, cooldownIncident);
      }
      return;
    }

    const reputation = this.reputation.bonus(ip, at);
    this.reputation.record(ip, rule.id, at);
    const breakdown = computeScore(rule.severity, 1, reputation);
    const created = this.now();
    const alert: Alert = {
      id: this.makeId(),
      ruleId: rule.id,
      ruleTitle: rule.title,
      severity: rule.severity,
      technique: rule.technique,
      groupBy: rule.group_by,
      groupKey,
      ip,
      user: trigger.user,
      host: trigger.host,
      eventIds: mergeIds([], detection.events),
      occurrences: 1,
      firstSeen: detection.events[0]?.timestamp ?? trigger.timestamp,
      lastSeen: trigger.timestamp,
      triggeredAt: trigger.timestamp,
      score: breakdown.total,
      scoreBreakdown: breakdown,
      incidentId: "",
      createdAt: created,
      updatedAt: created,
    };
    this.cooldowns.set(cooldownKey, { alert, until: at + (rule.cooldown ?? this.options.defaultCooldown) * 1000 });
    this.correlate(alert, result);
    result.alertsCreated.push(alert);
  }

  private correlate(alert: Alert, result: PipelineResult): void {
    const key = alert.ip ?? `${alert.groupBy}:${alert.groupKey}`;
    const at = alert.triggeredAt.getTime();
    const existing = this.activeIncidents.get(key);
    const windowMs = this.options.incidentWindow * 1000;
    if (existing && !closedStatuses.has(existing.status) && at - existing.lastSeen.getTime() <= windowMs) {
      alert.incidentId = existing.id;
      existing.alertIds.push(alert.id);
      existing.alertCount += 1;
      this.refreshIncident(existing, alert);
      if (!result.incidentsCreated.includes(existing)) pushUnique(result.incidentsUpdated, existing);
      return;
    }
    const created = this.now();
    const incident: Incident = {
      id: this.makeId(),
      key,
      title: `${alert.ruleTitle} — ${key}`,
      status: "open",
      severity: alert.severity,
      score: alert.score,
      critical: false,
      alertIds: [alert.id],
      ruleIds: [],
      techniques: [],
      alertCount: 1,
      firstSeen: alert.firstSeen,
      lastSeen: alert.lastSeen,
      createdAt: created,
      updatedAt: created,
    };
    alert.incidentId = incident.id;
    this.activeIncidents.set(key, incident);
    this.incidentsById.set(incident.id, incident);
    this.refreshIncident(incident, alert);
    result.incidentsCreated.push(incident);
  }

  private refreshIncident(incident: Incident, alert: Alert): void {
    if (!incident.ruleIds.includes(alert.ruleId)) incident.ruleIds.push(alert.ruleId);
    if (!incident.techniques.includes(alert.technique)) incident.techniques.push(alert.technique);
    incident.lastSeen = maxDate(incident.lastSeen, alert.lastSeen);
    incident.firstSeen = alert.firstSeen < incident.firstSeen ? alert.firstSeen : incident.firstSeen;
    // Incident score = best alert score + 5 points per additional ATT&CK technique (ADR 0005).
    const best = Math.max(this.bestAlertScore.get(incident.id) ?? 0, alert.score);
    this.bestAlertScore.set(incident.id, best);
    incident.score = Math.min(100, best + 5 * (incident.techniques.length - 1));
    incident.critical = incident.score >= this.options.criticalThreshold;
    const fromScore = severityFromScore(incident.score, this.options.criticalThreshold);
    incident.severity = maxSeverity(maxSeverity(incident.severity, alert.severity), fromScore);
    incident.updatedAt = this.now();
  }

  /** Analyst decision: a closed incident (resolved / false positive) never absorbs new alerts. */
  setIncidentStatus(incidentId: string, status: IncidentStatus): void {
    const incident = this.incidentsById.get(incidentId);
    if (!incident) return;
    incident.status = status;
    if (closedStatuses.has(status) && this.activeIncidents.get(incident.key) === incident) {
      this.activeIncidents.delete(incident.key);
    }
  }

  /** Restore correlation state after a restart. */
  hydrate(incidents: Incident[]): void {
    for (const incident of incidents) {
      this.incidentsById.set(incident.id, incident);
      this.bestAlertScore.set(incident.id, Math.max(0, incident.score - 5 * (incident.techniques.length - 1)));
      if (!closedStatuses.has(incident.status)) this.activeIncidents.set(incident.key, incident);
    }
  }
}

function mergeIds(current: string[], events: SecurityEvent[]): string[] {
  const ids = new Set(current);
  for (const event of events) {
    if (ids.size >= MAX_EVENT_IDS) break;
    ids.add(event.id);
  }
  return [...ids];
}

function pushUnique<T>(list: T[], item: T): void {
  if (!list.includes(item)) list.push(item);
}

function maxDate(a: Date, b: Date): Date {
  return a >= b ? a : b;
}

function maxSeverity(a: Severity, b: Severity): Severity {
  return severityRank[a] >= severityRank[b] ? a : b;
}
