import { randomUUID } from "node:crypto";
import { incidentStatuses, type Alert, type Incident, type IncidentStatus } from "../domain/alert.js";
import { computeAlertStats, MINUTE_MS, truncate } from "./stats.js";
import type {
  AgentKeyRecord,
  AgentKeyRepository,
  AlertQuery,
  AlertRepository,
  AuditEntry,
  AuditRepository,
  EventRepository,
  IncidentQuery,
  IncidentRepository,
  Page,
  Repositories,
  RuleRepository,
  StoredEvent,
  StoredRule,
  UserRecord,
  UserRepository,
} from "./types.js";

const clone = <T>(value: T): T => structuredClone(value);

function paginate<T>(items: T[], page: number, limit: number): Page<T> {
  const start = (page - 1) * limit;
  return { items: items.slice(start, start + limit).map(clone), total: items.length };
}

export class MemoryEventRepository implements EventRepository {
  readonly events = new Map<string, StoredEvent>();

  insertMany(events: StoredEvent[]): Promise<string[]> {
    const inserted: string[] = [];
    for (const event of events) {
      if (this.events.has(event.id)) continue;
      this.events.set(event.id, clone(event));
      inserted.push(event.id);
    }
    return Promise.resolve(inserted);
  }

  findByIds(ids: string[]): Promise<StoredEvent[]> {
    return Promise.resolve(
      ids
        .map((id) => this.events.get(id))
        .filter((e): e is StoredEvent => e !== undefined)
        .map(clone)
        .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime() || a.id.localeCompare(b.id)),
    );
  }

  countSince(since: Date): Promise<number> {
    return Promise.resolve([...this.events.values()].filter((e) => e.receivedAt >= since).length);
  }

  perMinute(since: Date): Promise<{ minute: string; count: number }[]> {
    const buckets = new Map<string, number>();
    for (const event of this.events.values()) {
      if (event.timestamp < since) continue;
      const minute = truncate(event.timestamp, MINUTE_MS);
      buckets.set(minute, (buckets.get(minute) ?? 0) + 1);
    }
    return Promise.resolve([...buckets].map(([minute, count]) => ({ minute, count })).sort((a, b) => a.minute.localeCompare(b.minute)));
  }
}

export class MemoryAlertRepository implements AlertRepository {
  readonly alerts = new Map<string, Alert>();

  upsert(alert: Alert): Promise<void> {
    this.alerts.set(alert.id, clone(alert));
    return Promise.resolve();
  }

  findById(id: string): Promise<Alert | null> {
    const alert = this.alerts.get(id);
    return Promise.resolve(alert ? clone(alert) : null);
  }

  list(query: AlertQuery): Promise<Page<Alert>> {
    const items = [...this.alerts.values()]
      .filter((a) => !query.severity || query.severity.includes(a.severity))
      .filter((a) => !query.ruleId || a.ruleId === query.ruleId)
      .filter((a) => !query.ip || a.ip === query.ip)
      .filter((a) => !query.incidentId || a.incidentId === query.incidentId)
      .filter((a) => !query.from || a.triggeredAt >= query.from)
      .filter((a) => !query.to || a.triggeredAt <= query.to)
      .sort((a, b) => b.triggeredAt.getTime() - a.triggeredAt.getTime());
    return Promise.resolve(paginate(items, query.page, query.limit));
  }

  stats(since: Date) {
    return Promise.resolve(computeAlertStats([...this.alerts.values()], since));
  }
}

export class MemoryIncidentRepository implements IncidentRepository {
  readonly incidents = new Map<string, Incident>();

  upsert(incident: Incident): Promise<void> {
    this.incidents.set(incident.id, clone(incident));
    return Promise.resolve();
  }

  findById(id: string): Promise<Incident | null> {
    const incident = this.incidents.get(id);
    return Promise.resolve(incident ? clone(incident) : null);
  }

  list(query: IncidentQuery): Promise<Page<Incident>> {
    const items = [...this.incidents.values()]
      .filter((i) => !query.status || query.status.includes(i.status))
      .filter((i) => !query.severity || query.severity.includes(i.severity))
      .filter((i) => !query.ip || i.key === query.ip)
      .sort((a, b) => b.lastSeen.getTime() - a.lastSeen.getTime());
    return Promise.resolve(paginate(items, query.page, query.limit));
  }

  listActive(since: Date): Promise<Incident[]> {
    return Promise.resolve(
      [...this.incidents.values()].filter((i) => (i.status === "open" || i.status === "in_progress") && i.lastSeen >= since).map(clone),
    );
  }

  countByStatus(): Promise<Record<IncidentStatus, number>> {
    const counts = Object.fromEntries(incidentStatuses.map((s) => [s, 0])) as Record<IncidentStatus, number>;
    for (const incident of this.incidents.values()) counts[incident.status] += 1;
    return Promise.resolve(counts);
  }

  countCritical(): Promise<number> {
    return Promise.resolve(
      [...this.incidents.values()].filter((i) => i.critical && (i.status === "open" || i.status === "in_progress")).length,
    );
  }
}

export class MemoryUserRepository implements UserRepository {
  readonly users = new Map<string, UserRecord>();

  findByEmail(email: string): Promise<UserRecord | null> {
    const user = [...this.users.values()].find((u) => u.email.toLowerCase() === email.toLowerCase());
    return Promise.resolve(user ? clone(user) : null);
  }

  findById(id: string): Promise<UserRecord | null> {
    const user = this.users.get(id);
    return Promise.resolve(user ? clone(user) : null);
  }

  list(): Promise<UserRecord[]> {
    return Promise.resolve([...this.users.values()].map(clone).sort((a, b) => a.email.localeCompare(b.email)));
  }

  async create(user: Pick<UserRecord, "email" | "displayName" | "passwordHash" | "role">): Promise<UserRecord> {
    if (await this.findByEmail(user.email)) throw new Error("duplicate email");
    const record: UserRecord = { ...user, id: randomUUID(), disabled: false, createdAt: new Date(), lastLoginAt: null };
    this.users.set(record.id, record);
    return clone(record);
  }

  update(id: string, patch: Partial<Pick<UserRecord, "displayName" | "passwordHash" | "role" | "disabled">>): Promise<UserRecord | null> {
    const user = this.users.get(id);
    if (!user) return Promise.resolve(null);
    Object.assign(user, patch);
    return Promise.resolve(clone(user));
  }

  touchLogin(id: string): Promise<void> {
    const user = this.users.get(id);
    if (user) user.lastLoginAt = new Date();
    return Promise.resolve();
  }

  count(): Promise<number> {
    return Promise.resolve(this.users.size);
  }
}

export class MemoryRuleRepository implements RuleRepository {
  readonly rules = new Map<string, StoredRule>();

  list(): Promise<StoredRule[]> {
    return Promise.resolve([...this.rules.values()].map(clone).sort((a, b) => a.id.localeCompare(b.id)));
  }

  get(id: string): Promise<StoredRule | null> {
    const rule = this.rules.get(id);
    return Promise.resolve(rule ? clone(rule) : null);
  }

  insertIfMissing(rule: Omit<StoredRule, "version" | "updatedAt">): Promise<boolean> {
    if (this.rules.has(rule.id)) return Promise.resolve(false);
    this.rules.set(rule.id, { ...clone(rule), version: 1, updatedAt: new Date() });
    return Promise.resolve(true);
  }

  update(id: string, rule: Pick<StoredRule, "definition" | "sourceYaml" | "updatedBy">): Promise<StoredRule | null> {
    const current = this.rules.get(id);
    if (!current) return Promise.resolve(null);
    const next: StoredRule = { ...current, ...clone(rule), version: current.version + 1, updatedAt: new Date() };
    this.rules.set(id, next);
    return Promise.resolve(clone(next));
  }
}

export class MemoryAgentKeyRepository implements AgentKeyRepository {
  readonly keys = new Map<string, AgentKeyRecord>();

  create(key: Pick<AgentKeyRecord, "name" | "prefix" | "keyHash" | "createdBy">): Promise<AgentKeyRecord> {
    const record: AgentKeyRecord = { ...key, id: randomUUID(), createdAt: new Date(), lastUsedAt: null, revokedAt: null };
    this.keys.set(record.id, record);
    return Promise.resolve(clone(record));
  }

  findByPrefix(prefix: string): Promise<AgentKeyRecord | null> {
    const key = [...this.keys.values()].find((k) => k.prefix === prefix);
    return Promise.resolve(key ? clone(key) : null);
  }

  list(): Promise<AgentKeyRecord[]> {
    return Promise.resolve([...this.keys.values()].map(clone).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()));
  }

  revoke(id: string): Promise<AgentKeyRecord | null> {
    const key = this.keys.get(id);
    if (!key) return Promise.resolve(null);
    key.revokedAt ??= new Date();
    return Promise.resolve(clone(key));
  }

  touch(id: string): Promise<void> {
    const key = this.keys.get(id);
    if (key) key.lastUsedAt = new Date();
    return Promise.resolve();
  }

  count(): Promise<number> {
    return Promise.resolve(this.keys.size);
  }
}

export class MemoryAuditRepository implements AuditRepository {
  readonly entries: AuditEntry[] = [];

  record(entry: Omit<AuditEntry, "id" | "at">): Promise<AuditEntry> {
    const full: AuditEntry = { ...clone(entry), id: String(this.entries.length + 1), at: new Date() };
    this.entries.unshift(full);
    return Promise.resolve(clone(full));
  }

  list(page: number, limit: number): Promise<Page<AuditEntry>> {
    return Promise.resolve(paginate(this.entries, page, limit));
  }
}

export function createMemoryRepositories(): Repositories & {
  events: MemoryEventRepository;
  alerts: MemoryAlertRepository;
  incidents: MemoryIncidentRepository;
  users: MemoryUserRepository;
  rules: MemoryRuleRepository;
  agentKeys: MemoryAgentKeyRepository;
  audit: MemoryAuditRepository;
} {
  return {
    events: new MemoryEventRepository(),
    alerts: new MemoryAlertRepository(),
    incidents: new MemoryIncidentRepository(),
    users: new MemoryUserRepository(),
    rules: new MemoryRuleRepository(),
    agentKeys: new MemoryAgentKeyRepository(),
    audit: new MemoryAuditRepository(),
    ping: () => Promise.resolve(),
  };
}
