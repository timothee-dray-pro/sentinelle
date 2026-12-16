import { Router } from "express";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { Repositories } from "../../repositories/types.js";
import { generateAgentKey } from "../../security/agentKeys.js";
import { hashPassword } from "../../security/passwords.js";
import { requireCsrfHeader, requireRole } from "../auth.js";
import { HttpError, parseOr400 } from "../errors.js";
import { agentKeyCreateSchema, auditQuerySchema, idParam, userCreateSchema, userPatchSchema } from "../schemas.js";
import { serializeAgentKey, serializeUser } from "../serialize.js";

/** Administration: users and roles, agent keys, audit log. Admin role only. */
export function adminRouter(repos: Repositories, hub: RealtimeHub): Router {
  const router = Router();
  router.use(requireRole(repos, "admin"), requireCsrfHeader);

  const audit = (req: { user?: { id: string; email: string } }, action: string, targetType: string, targetId: string, details: Record<string, unknown> = {}) =>
    repos.audit.record({ actorId: req.user?.id ?? null, actorEmail: req.user?.email ?? null, action, targetType, targetId, details });

  router.get("/users", async (_req, res) => {
    res.json((await repos.users.list()).map(serializeUser));
  });

  router.post("/users", async (req, res) => {
    const body = parseOr400(userCreateSchema, req.body);
    if (await repos.users.findByEmail(body.email)) throw new HttpError(409, "un compte existe déjà avec cet e-mail");
    const user = await repos.users.create({ email: body.email, displayName: body.displayName, role: body.role, passwordHash: await hashPassword(body.password) });
    await audit(req, "user.created", "user", user.id, { email: user.email, role: user.role });
    res.status(201).json(serializeUser(user));
  });

  router.patch("/users/:id", async (req, res) => {
    const { id } = parseOr400(idParam, req.params);
    const body = parseOr400(userPatchSchema, req.body);
    if (id === req.user?.id && (body.disabled === true || (body.role && body.role !== "admin"))) {
      throw new HttpError(400, "vous ne pouvez pas désactiver votre propre compte ni retirer votre rôle administrateur");
    }
    const user = await repos.users.update(id, {
      ...(body.displayName ? { displayName: body.displayName } : {}),
      ...(body.role ? { role: body.role } : {}),
      ...(body.disabled !== undefined ? { disabled: body.disabled } : {}),
      ...(body.password ? { passwordHash: await hashPassword(body.password) } : {}),
    });
    if (!user) throw new HttpError(404, "utilisateur introuvable");
    const { password: _p, ...changes } = body;
    await audit(req, "user.updated", "user", id, { ...changes, ...(body.password ? { passwordChanged: true } : {}) });
    res.json(serializeUser(user));
  });

  router.get("/agent-keys", async (_req, res) => {
    res.json((await repos.agentKeys.list()).map(serializeAgentKey));
  });

  router.post("/agent-keys", async (req, res) => {
    const { name } = parseOr400(agentKeyCreateSchema, req.body);
    const generated = generateAgentKey();
    const record = await repos.agentKeys.create({ name, prefix: generated.prefix, keyHash: generated.hash, createdBy: req.user?.id ?? null });
    await audit(req, "agent_key.created", "agent_key", record.id, { name, prefix: record.prefix });
    hub.publish("admin", "agent-key:created", serializeAgentKey(record));
    res.status(201).json({ ...serializeAgentKey(record), key: generated.key });
  });

  router.delete("/agent-keys/:id", async (req, res) => {
    const { id } = parseOr400(idParam, req.params);
    const record = await repos.agentKeys.revoke(id);
    if (!record) throw new HttpError(404, "clé introuvable");
    await audit(req, "agent_key.revoked", "agent_key", id, { prefix: record.prefix });
    hub.publish("admin", "agent-key:revoked", serializeAgentKey(record));
    res.status(204).end();
  });

  router.get("/audit", async (req, res) => {
    const q = parseOr400(auditQuerySchema, req.query);
    const page = await repos.audit.list(q.page, q.limit);
    res.json({ items: page.items.map(({ actorId: _a, ...entry }) => entry), total: page.total, page: q.page, limit: q.limit });
  });
  return router;
}
