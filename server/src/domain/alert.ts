import type { GroupBy, Severity } from "./rule.js";

export const incidentStatuses = ["open", "in_progress", "false_positive", "resolved"] as const;
export type IncidentStatus = (typeof incidentStatuses)[number];
export const closedStatuses: ReadonlySet<IncidentStatus> = new Set(["false_positive", "resolved"]);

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
  groupBy: GroupBy;
  groupKey: string;
  ip: string | null;
  user: string | null;
  host: string | null;
  eventIds: string[];
  occurrences: number;
  firstSeen: Date;
  lastSeen: Date;
  triggeredAt: Date;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  incidentId: string;
  createdAt: Date;
  updatedAt: Date;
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
  firstSeen: Date;
  lastSeen: Date;
  createdAt: Date;
  updatedAt: Date;
}
