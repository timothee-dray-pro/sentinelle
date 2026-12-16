import type { Alert, Incident, IncidentStatus } from "../domain/alert.js";
import type { SecurityEvent } from "../domain/event.js";
import type { Rule, Severity } from "../domain/rule.js";

export const roles = ["reader", "analyst", "admin"] as const;
export type Role = (typeof roles)[number];
export const roleRank: Record<Role, number> = { reader: 0, analyst: 1, admin: 2 };

export interface StoredEvent extends SecurityEvent {
  receivedAt: Date;
  agentKeyId: string | null;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface AlertQuery {
  severity?: Severity[];
  ruleId?: string;
  ip?: string;
  incidentId?: string;
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
}

export interface IncidentQuery {
  status?: IncidentStatus[];
  severity?: Severity[];
  ip?: string;
  page: number;
  limit: number;
}

export interface AlertStats {
  total: number;
  bySeverity: Record<Severity, number>;
  byTechnique: { technique: string; count: number }[];
  byHour: { hour: string; count: number }[];
}

export interface EventRepository {
  /** Inserts events, ignoring ids already stored; returns the ids actually inserted. */
  insertMany(events: StoredEvent[]): Promise<string[]>;
  findByIds(ids: string[]): Promise<StoredEvent[]>;
  countSince(since: Date): Promise<number>;
  perMinute(since: Date): Promise<{ minute: string; count: number }[]>;
}

export interface AlertRepository {
  upsert(alert: Alert): Promise<void>;
  findById(id: string): Promise<Alert | null>;
  list(query: AlertQuery): Promise<Page<Alert>>;
  stats(since: Date): Promise<AlertStats>;
}

export interface IncidentRepository {
  upsert(incident: Incident): Promise<void>;
  findById(id: string): Promise<Incident | null>;
  list(query: IncidentQuery): Promise<Page<Incident>>;
  listActive(since: Date): Promise<Incident[]>;
  countByStatus(): Promise<Record<IncidentStatus, number>>;
  countCritical(): Promise<number>;
}

export interface UserRecord {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  role: Role;
  disabled: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
}

export interface UserRepository {
  findByEmail(email: string): Promise<UserRecord | null>;
  findById(id: string): Promise<UserRecord | null>;
  list(): Promise<UserRecord[]>;
  create(user: Pick<UserRecord, "email" | "displayName" | "passwordHash" | "role">): Promise<UserRecord>;
  update(id: string, patch: Partial<Pick<UserRecord, "displayName" | "passwordHash" | "role" | "disabled">>): Promise<UserRecord | null>;
  touchLogin(id: string): Promise<void>;
  count(): Promise<number>;
}

export interface StoredRule {
  id: string;
  definition: Rule;
  sourceYaml: string;
  version: number;
  updatedAt: Date;
  updatedBy: string | null;
}

export interface RuleRepository {
  list(): Promise<StoredRule[]>;
  get(id: string): Promise<StoredRule | null>;
  /** Inserts the rule only if its id is unknown; returns true when inserted. */
  insertIfMissing(rule: Omit<StoredRule, "version" | "updatedAt">): Promise<boolean>;
  update(id: string, rule: Pick<StoredRule, "definition" | "sourceYaml" | "updatedBy">): Promise<StoredRule | null>;
}

export interface AgentKeyRecord {
  id: string;
  name: string;
  prefix: string;
  keyHash: string;
  createdAt: Date;
  createdBy: string | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export interface AgentKeyRepository {
  create(key: Pick<AgentKeyRecord, "name" | "prefix" | "keyHash" | "createdBy">): Promise<AgentKeyRecord>;
  findByPrefix(prefix: string): Promise<AgentKeyRecord | null>;
  list(): Promise<AgentKeyRecord[]>;
  revoke(id: string): Promise<AgentKeyRecord | null>;
  touch(id: string): Promise<void>;
  count(): Promise<number>;
}

export interface AuditEntry {
  id: string;
  at: Date;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
}

export interface AuditRepository {
  record(entry: Omit<AuditEntry, "id" | "at">): Promise<AuditEntry>;
  list(page: number, limit: number): Promise<Page<AuditEntry>>;
}

export interface Repositories {
  events: EventRepository;
  alerts: AlertRepository;
  incidents: IncidentRepository;
  users: UserRepository;
  rules: RuleRepository;
  agentKeys: AgentKeyRepository;
  audit: AuditRepository;
  /** Resolves when every backing store answers; rejects otherwise. */
  ping(): Promise<void>;
}
