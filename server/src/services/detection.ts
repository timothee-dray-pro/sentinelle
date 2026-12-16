import type { Logger } from "pino";
import type { Alert, Incident, IncidentStatus } from "../domain/alert.js";
import type { SecurityEvent } from "../domain/event.js";
import type { DetectionPipeline } from "../engine/pipeline.js";
import { serializeAlert } from "../http/serialize.js";
import type { Metrics } from "../metrics.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { Repositories, StoredEvent } from "../repositories/types.js";

export interface Actor {
  id: string;
  email: string;
}

/** Live orchestration: store events, run the pipeline, persist alerts and incidents, broadcast them. */
export class DetectionService {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly repos: Repositories,
    readonly pipeline: DetectionPipeline,
    private readonly hub: RealtimeHub,
    private readonly metrics: Metrics,
    private readonly logger: Logger,
  ) {}

  /** Batches are processed one at a time so that rule windows see events in order. */
  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  ingest(events: SecurityEvent[], agentKeyId: string | null): Promise<{ accepted: number; duplicates: number }> {
    return this.serialize(async () => {
      const timer = this.metrics.ingestionLatency.startTimer();
      const receivedAt = new Date();
      const stored: StoredEvent[] = events.map((event) => ({ ...event, receivedAt, agentKeyId }));
      const inserted = new Set(await this.repos.events.insertMany(stored));
      const fresh = stored.filter((event) => inserted.has(event.id)).sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
      for (const event of fresh) this.metrics.eventsReceived.inc({ source: event.source });
      this.metrics.eventsDuplicated.inc(events.length - fresh.length);

      const created = new Map<string, Alert>();
      const updated = new Map<string, Alert>();
      const newIncidents = new Map<string, Incident>();
      const changedIncidents = new Map<string, Incident>();
      for (const event of fresh) {
        const result = this.pipeline.process(event);
        for (const alert of result.alertsCreated) created.set(alert.id, alert);
        for (const alert of result.alertsUpdated) if (!created.has(alert.id)) updated.set(alert.id, alert);
        for (const incident of result.incidentsCreated) newIncidents.set(incident.id, incident);
        for (const incident of result.incidentsUpdated) if (!newIncidents.has(incident.id)) changedIncidents.set(incident.id, incident);
      }

      await Promise.all([...created.values(), ...updated.values()].map((alert) => this.repos.alerts.upsert(alert)));
      await Promise.all([...newIncidents.values(), ...changedIncidents.values()].map((incident) => this.repos.incidents.upsert(incident)));

      for (const incident of newIncidents.values()) this.hub.publish("feed", "incident:new", incident);
      for (const alert of created.values()) {
        this.metrics.alertsEmitted.inc({ rule: alert.ruleId, severity: alert.severity });
        this.hub.publish("feed", "alert:new", serializeAlert(alert));
      }
      for (const alert of updated.values()) this.hub.publish("feed", "alert:update", serializeAlert(alert));
      for (const incident of changedIncidents.values()) this.hub.publish("feed", "incident:update", incident);
      timer();
      if (created.size > 0) this.logger.info({ alerts: created.size, incidents: newIncidents.size }, "alerts emitted");
      return { accepted: fresh.length, duplicates: events.length - fresh.length };
    });
  }

  async reloadRules(): Promise<void> {
    const rules = await this.repos.rules.list();
    this.pipeline.setRules(rules.map((stored) => stored.definition));
  }

  async hydrate(windowSeconds: number): Promise<number> {
    const active = await this.repos.incidents.listActive(new Date(Date.now() - windowSeconds * 1000));
    this.pipeline.hydrate(active);
    return active.length;
  }

  setIncidentStatus(id: string, status: IncidentStatus, actor: Actor, comment?: string): Promise<Incident | null> {
    return this.serialize(async () => {
      const incident = await this.repos.incidents.findById(id);
      if (!incident) return null;
      const previous = incident.status;
      incident.status = status;
      incident.updatedAt = new Date();
      await this.repos.incidents.upsert(incident);
      this.pipeline.setIncidentStatus(id, status);
      await this.repos.audit.record({
        actorId: actor.id,
        actorEmail: actor.email,
        action: "incident.status_changed",
        targetType: "incident",
        targetId: id,
        details: { from: previous, to: status, ...(comment ? { comment } : {}) },
      });
      this.hub.publish("feed", "incident:update", incident);
      return incident;
    });
  }
}
