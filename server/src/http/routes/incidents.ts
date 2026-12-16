import { Router } from "express";
import type { Repositories } from "../../repositories/types.js";
import type { DetectionService } from "../../services/detection.js";
import { requireCsrfHeader, requireRole } from "../auth.js";
import { HttpError, parseOr400 } from "../errors.js";
import { idParam, incidentPatchSchema, incidentQuerySchema } from "../schemas.js";
import { serializeAlert } from "../serialize.js";

export function incidentsRouter(repos: Repositories, detection: DetectionService): Router {
  const router = Router();

  router.get("/", requireRole(repos, "reader"), async (req, res) => {
    const q = parseOr400(incidentQuerySchema, req.query);
    const page = await repos.incidents.list({
      ...(q.status ? { status: q.status } : {}),
      ...(q.severity ? { severity: q.severity } : {}),
      ...(q.ip ? { ip: q.ip } : {}),
      page: q.page,
      limit: q.limit,
    });
    res.json({ items: page.items, total: page.total, page: q.page, limit: q.limit });
  });

  router.get("/:id", requireRole(repos, "reader"), async (req, res) => {
    const { id } = parseOr400(idParam, req.params);
    const incident = await repos.incidents.findById(id);
    if (!incident) throw new HttpError(404, "incident introuvable");
    const alerts = await repos.alerts.list({ incidentId: id, page: 1, limit: 200 });
    res.json({ incident, alerts: alerts.items.map(serializeAlert) });
  });

  router.patch("/:id", requireRole(repos, "analyst"), requireCsrfHeader, async (req, res) => {
    const { id } = parseOr400(idParam, req.params);
    const body = parseOr400(incidentPatchSchema, req.body);
    const user = req.user;
    if (!user) throw new HttpError(401, "authentification requise");
    const incident = await detection.setIncidentStatus(id, body.status, user, body.comment);
    if (!incident) throw new HttpError(404, "incident introuvable");
    res.json(incident);
  });
  return router;
}
