export const severities = ["low", "medium", "high", "critical"] as const;
export type Severity = (typeof severities)[number];
export const incidentStatuses = ["open", "in_progress", "false_positive", "resolved"] as const;
export type IncidentStatus = (typeof incidentStatuses)[number];
export const roles = ["reader", "analyst", "admin"] as const;
export type Role = (typeof roles)[number];

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
}

export interface ScoreBreakdown {
  severity: number;
  occurrences: number;
  reputation: number;
  total: number;
}

export interface Alert {
  id: string;
  ruleId: string;
  ruleTitle: string;
  severity: Severity;
  technique: string;
  groupBy: string;
  groupKey: string;
  ip: string | null;
  user: string | null;
  host: string | null;
  eventCount: number;
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  triggeredAt: string;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  incidentId: string;
}

export interface Incident {
  id: string;
  key: string;
  title: string;
  status: IncidentStatus;
  severity: Severity;
  score: number;
  critical: boolean;
  alertIds: string[];
  ruleIds: string[];
  techniques: string[];
  alertCount: number;
  firstSeen: string;
  lastSeen: string;
}

export interface StoredEvent {
  id: string;
  timestamp: string;
  source: "web" | "auth" | "app";
  host: string;
  ip: string | null;
  user: string | null;
  action: string;
  status: string;
  path: string | null;
  raw: string;
  meta: Record<string, unknown>;
  receivedAt: string;
}

export interface RuleDefinition {
  id: string;
  title: string;
  description?: string;
  severity: Severity;
  technique: string;
  enabled?: boolean;
  condition: { type: string };
  threshold?: number;
  window?: number;
  group_by?: string;
  cooldown?: number;
  references?: string[];
}

export interface StoredRule {
  id: string;
  definition: RuleDefinition;
  sourceYaml: string;
  version: number;
  updatedAt: string;
  updatedBy: string | null;
}

export interface RuleValidation {
  valid: boolean;
  errors: { path: string; message: string; line?: number }[];
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface Stats {
  totals: { events24h: number; alerts24h: number; openIncidents: number; criticalIncidents: number };
  bySeverity: Record<Severity, number>;
  byTechnique: { technique: string; count: number }[];
  byHour: { hour: string; count: number }[];
  eventsPerMinute: { minute: string; count: number }[];
  incidentsByStatus: Record<IncidentStatus, number>;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  disabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AgentKey {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface AuditEntry {
  id: string;
  at: string;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
}

export interface AlertDetail {
  alert: Alert;
  events: StoredEvent[];
  incident: Incident | null;
  rule: (RuleDefinition & { version: number }) | null;
}

export interface IncidentDetail {
  incident: Incident;
  alerts: Alert[];
}

export interface Scenario {
  id: string;
  title: string;
  technique: string;
  tactic: string;
  description: string;
  variants: string[];
}

export interface ScenarioRun {
  run_id: string;
  scenario: string;
  technique: string;
  variant: string;
  attacker_ip: string;
  lines: number;
  started_at: string;
}

export interface HubMessage<T = unknown> {
  seq: number;
  type: string;
  room: "feed" | "config" | "admin";
  at: string;
  payload: T;
}
