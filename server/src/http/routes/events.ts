import { randomUUID } from "node:crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { ingestBatchSchema, toSecurityEvent } from "../../domain/event.js";
import type { Repositories } from "../../repositories/types.js";
import type { DetectionService } from "../../services/detection.js";
import { requireAgentKey } from "../auth.js";
import { parseOr400 } from "../errors.js";

export function eventsRouter(repos: Repositories, detection: DetectionService, limit: number): Router {
  const router = Router();
  const limiter = rateLimit({ windowMs: 60_000, limit, standardHeaders: "draft-8", legacyHeaders: false });
  router.post("/", limiter, requireAgentKey(repos), async (req, res) => {
    const batch = parseOr400(ingestBatchSchema, req.body);
    const events = batch.events.map((input) => toSecurityEvent(input, () => randomUUID().replace(/-/g, "")));
    const result = await detection.ingest(events, req.agentKeyId ?? null);
    res.status(202).json(result);
  });
  return router;
}
