import { Router } from "express";
import { parseRuleYaml } from "../../domain/rule.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { Repositories } from "../../repositories/types.js";
import type { DetectionService } from "../../services/detection.js";
import { requireCsrfHeader, requireRole } from "../auth.js";
import { HttpError, parseOr400 } from "../errors.js";
import { idParam, ruleSourceSchema } from "../schemas.js";

export function rulesRouter(repos: Repositories, detection: DetectionService, hub: RealtimeHub): Router {
  const router = Router();

  router.get("/", requireRole(repos, "analyst"), async (_req, res) => {
    res.json(await repos.rules.list());
  });

  router.post("/validate", requireRole(repos, "analyst"), requireCsrfHeader, (req, res) => {
    const { yaml } = parseOr400(ruleSourceSchema, req.body);
    const result = parseRuleYaml(yaml);
    res.json(result.ok ? { valid: true, errors: [] } : { valid: false, errors: result.errors });
  });

  router.get("/:id", requireRole(repos, "analyst"), async (req, res) => {
    const { id } = parseOr400(idParam, req.params);
    const rule = await repos.rules.get(id);
    if (!rule) throw new HttpError(404, "règle introuvable");
    res.json(rule);
  });

  router.put("/:id", requireRole(repos, "admin"), requireCsrfHeader, async (req, res) => {
    const { id } = parseOr400(idParam, req.params);
    const { yaml } = parseOr400(ruleSourceSchema, req.body);
    const parsed = parseRuleYaml(yaml);
    if (!parsed.ok) throw new HttpError(400, "règle invalide", parsed.errors);
    if (parsed.rule.id !== id) throw new HttpError(400, "l'identifiant de la règle ne peut pas changer", [{ path: "id", message: `attendu : ${id}` }]);
    const previous = await repos.rules.get(id);
    if (!previous) throw new HttpError(404, "règle introuvable");
    const user = req.user;
    const updated = await repos.rules.update(id, { definition: parsed.rule, sourceYaml: yaml, updatedBy: user?.id ?? null });
    if (!updated) throw new HttpError(404, "règle introuvable");
    await detection.reloadRules();
    await repos.audit.record({
      actorId: user?.id ?? null,
      actorEmail: user?.email ?? null,
      action: "rule.updated",
      targetType: "rule",
      targetId: id,
      details: { fromVersion: previous.version, toVersion: updated.version, enabled: parsed.rule.enabled },
    });
    hub.publish("config", "rule:updated", { id, version: updated.version, enabled: parsed.rule.enabled });
    res.json(updated);
  });
  return router;
}
