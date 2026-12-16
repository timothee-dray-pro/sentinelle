import { Router } from "express";
import type { Repositories } from "../../repositories/types.js";
import { HOUR_MS, MINUTE_MS, truncate } from "../../repositories/stats.js";
import { requireRole } from "../auth.js";

function fill<K extends string>(rows: Record<K, string>[], key: K, start: number, unit: number, count: number) {
  const index = new Map(rows.map((row) => [row[key], row]));
  return Array.from({ length: count }, (_, i) => {
    const stamp = new Date(start + i * unit).toISOString();
    const row = index.get(stamp) as { count?: number } | undefined;
    return { [key]: stamp, count: row?.count ?? 0 } as Record<K, string> & { count: number };
  });
}

export function statsRouter(repos: Repositories): Router {
  const router = Router();
  router.get("/", requireRole(repos, "reader"), async (_req, res) => {
    const now = Date.now();
    const hourStart = Date.parse(truncate(new Date(now - 23 * HOUR_MS), HOUR_MS));
    const minuteStart = Date.parse(truncate(new Date(now - 59 * MINUTE_MS), MINUTE_MS));
    const [events24h, perMinute, alertStats, byStatus, critical] = await Promise.all([
      repos.events.countSince(new Date(now - 24 * HOUR_MS)),
      repos.events.perMinute(new Date(minuteStart)),
      repos.alerts.stats(new Date(hourStart)),
      repos.incidents.countByStatus(),
      repos.incidents.countCritical(),
    ]);
    res.json({
      totals: {
        events24h,
        alerts24h: alertStats.total,
        openIncidents: byStatus.open + byStatus.in_progress,
        criticalIncidents: critical,
      },
      bySeverity: alertStats.bySeverity,
      byTechnique: alertStats.byTechnique,
      byHour: fill(alertStats.byHour, "hour", hourStart, HOUR_MS, 24),
      eventsPerMinute: fill(perMinute, "minute", minuteStart, MINUTE_MS, 60),
      incidentsByStatus: byStatus,
    });
  });
  return router;
}
