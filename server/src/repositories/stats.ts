import type { Alert } from "../domain/alert.js";
import { severities, type Severity } from "../domain/rule.js";
import type { AlertStats } from "./types.js";

export const HOUR_MS = 3_600_000;
export const MINUTE_MS = 60_000;

export function emptySeverityCounts(): Record<Severity, number> {
  return Object.fromEntries(severities.map((s) => [s, 0])) as Record<Severity, number>;
}

export function truncate(date: Date, unitMs: number): string {
  return new Date(Math.floor(date.getTime() / unitMs) * unitMs).toISOString();
}

/** Shared in-memory aggregation (used by the memory repository and as reference in tests). */
export function computeAlertStats(alerts: Alert[], since: Date): AlertStats {
  const recent = alerts.filter((alert) => alert.triggeredAt >= since);
  const bySeverity = emptySeverityCounts();
  const byTechnique = new Map<string, number>();
  const byHour = new Map<string, number>();
  for (const alert of recent) {
    bySeverity[alert.severity] += 1;
    byTechnique.set(alert.technique, (byTechnique.get(alert.technique) ?? 0) + 1);
    const hour = truncate(alert.triggeredAt, HOUR_MS);
    byHour.set(hour, (byHour.get(hour) ?? 0) + 1);
  }
  return {
    total: recent.length,
    bySeverity,
    byTechnique: [...byTechnique].map(([technique, count]) => ({ technique, count })).sort((a, b) => b.count - a.count),
    byHour: [...byHour].map(([hour, count]) => ({ hour, count })).sort((a, b) => a.hour.localeCompare(b.hour)),
  };
}
