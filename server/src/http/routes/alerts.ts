import { Router } from "express";
import type { Repositories } from "../../repositories/types.js";
import { requireRole } from "../auth.js";
import { HttpError, parseOr400 } from "../errors.js";
import { alertQuerySchema, idParam } from "../schemas.js";
import { serializeAlert } from "../serialize.js";

export function alertsRouter(repos: Repositories): Router {
  const router = Router();
  router.use(requireRole(repos, "reader"));

  router.get("/", async (req, res) => {
    const q = parseOr400(alertQuerySchema, req.query);
    const page = await repos.alerts.list({
      ...(q.severity ? { severity: q.severity } : {}),
      ...(q.rule ? { ruleId: q.rule } : {}),
      ...(q.ip ? { ip: q.ip } : {}),
      ...(q.incident ? { incidentId: q.incident } : {}),
      ...(q.from ? { from: new Date(q.from) } : {}),
      ...(q.to ? { to: new Date(q.to) } : {}),
      page: q.page,
      limit: q.limit,
    });
    res.json({ items: page.items.map(serializeAlert), total: page.total, page: q.page, limit: q.limit });
  });

  router.get("/:id", async (req, res) => {
    const { id } = parseOr400(idParam, req.params);
    const alert = await repos.alerts.findById(id);
    if (!alert) throw new HttpError(404, "alerte introuvable");
    const [events, incident, rule] = await Promise.all([
      repos.events.findByIds(alert.eventIds),
      repos.incidents.findById(alert.incidentId),
      repos.rules.get(alert.ruleId),
    ]);
    res.json({
      alert: serializeAlert(alert),
      events: events.map(({ agentKeyId: _a, ...event }) => event),
      incident,
      rule: rule ? { ...rule.definition, version: rule.version } : null,
    });
  });
  return router;
}
