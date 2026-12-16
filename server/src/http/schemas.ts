import { z } from "zod";
import "../domain/zod-locale.js";
import { incidentStatuses } from "../domain/alert.js";
import { eventSources, ipAddressSchema } from "../domain/event.js";
import { severities } from "../domain/rule.js";
import { roles } from "../repositories/types.js";

const csv = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .transform((value) => value.split(",").filter(Boolean))
    .pipe(z.array(z.enum(values)).min(1));

export const pageQuery = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
};

export const alertQuerySchema = z.object({
  severity: csv(severities).optional().meta({ description: "Sévérités séparées par des virgules" }),
  rule: z.string().max(64).optional(),
  ip: ipAddressSchema.optional(),
  incident: z.string().max(64).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  ...pageQuery,
});

export const incidentQuerySchema = z.object({
  status: csv(incidentStatuses).optional(),
  severity: csv(severities).optional(),
  ip: ipAddressSchema.optional(),
  ...pageQuery,
});

export const auditQuerySchema = z.object({ ...pageQuery });
export const idParam = z.object({ id: z.string().min(1).max(64) });

export const loginSchema = z.object({ email: z.email().max(254), password: z.string().min(1).max(256) }).strict().meta({ id: "Login" });
export const incidentPatchSchema = z
  .object({ status: z.enum(incidentStatuses), comment: z.string().max(1000).optional() })
  .strict()
  .meta({ id: "IncidentPatch" });
export const ruleSourceSchema = z.object({ yaml: z.string().min(1).max(20_000) }).strict().meta({ id: "RuleSource" });
export const userCreateSchema = z
  .object({
    email: z.email().max(254),
    displayName: z.string().min(1).max(100),
    password: z.string().min(12).max(256),
    role: z.enum(roles),
  })
  .strict()
  .meta({ id: "UserCreate" });
export const userPatchSchema = z
  .object({
    displayName: z.string().min(1).max(100).optional(),
    password: z.string().min(12).max(256).optional(),
    role: z.enum(roles).optional(),
    disabled: z.boolean().optional(),
  })
  .strict()
  .meta({ id: "UserPatch" });
export const agentKeyCreateSchema = z.object({ name: z.string().min(1).max(100) }).strict().meta({ id: "AgentKeyCreate" });

// ---------------------------------------------------------------- responses (documentation)
const isoDate = z.iso.datetime();
export const errorSchema = z
  .object({ error: z.string(), details: z.array(z.object({ path: z.string(), message: z.string() })).optional() })
  .meta({ id: "Error" });
export const sessionUserSchema = z
  .object({ id: z.string(), email: z.string(), displayName: z.string(), role: z.enum(roles) })
  .meta({ id: "SessionUser" });
export const scoreSchema = z
  .object({ severity: z.number(), occurrences: z.number(), reputation: z.number(), total: z.number() })
  .meta({ id: "ScoreBreakdown" });
export const alertSchema = z
  .object({
    id: z.string(),
    ruleId: z.string(),
    ruleTitle: z.string(),
    severity: z.enum(severities),
    technique: z.string(),
    groupBy: z.string(),
    groupKey: z.string(),
    ip: z.string().nullable(),
    user: z.string().nullable(),
    host: z.string().nullable(),
    eventCount: z.number(),
    occurrences: z.number(),
    firstSeen: isoDate,
    lastSeen: isoDate,
    triggeredAt: isoDate,
    score: z.number(),
    scoreBreakdown: scoreSchema,
    incidentId: z.string(),
  })
  .meta({ id: "Alert" });
export const incidentSchema = z
  .object({
    id: z.string(),
    key: z.string(),
    title: z.string(),
    status: z.enum(incidentStatuses),
    severity: z.enum(severities),
    score: z.number(),
    critical: z.boolean(),
    alertIds: z.array(z.string()),
    ruleIds: z.array(z.string()),
    techniques: z.array(z.string()),
    alertCount: z.number(),
    firstSeen: isoDate,
    lastSeen: isoDate,
  })
  .meta({ id: "Incident" });
export const storedEventSchema = z
  .object({
    id: z.string(),
    timestamp: isoDate,
    source: z.enum(eventSources),
    host: z.string(),
    ip: z.string().nullable(),
    user: z.string().nullable(),
    action: z.string(),
    status: z.string(),
    path: z.string().nullable(),
    raw: z.string(),
    meta: z.record(z.string(), z.unknown()),
    receivedAt: isoDate,
  })
  .meta({ id: "StoredEvent" });
export const storedRuleSchema = z
  .object({
    id: z.string(),
    definition: z.record(z.string(), z.unknown()),
    sourceYaml: z.string(),
    version: z.number(),
    updatedAt: isoDate,
    updatedBy: z.string().nullable(),
  })
  .meta({ id: "StoredRule" });
export const ruleValidationSchema = z
  .object({
    valid: z.boolean(),
    errors: z.array(z.object({ path: z.string(), message: z.string(), line: z.number().optional() })),
  })
  .meta({ id: "RuleValidation" });
export const statsSchema = z
  .object({
    totals: z.object({ events24h: z.number(), alerts24h: z.number(), openIncidents: z.number(), criticalIncidents: z.number() }),
    bySeverity: z.record(z.enum(severities), z.number()),
    byTechnique: z.array(z.object({ technique: z.string(), count: z.number() })),
    byHour: z.array(z.object({ hour: isoDate, count: z.number() })),
    eventsPerMinute: z.array(z.object({ minute: isoDate, count: z.number() })),
    incidentsByStatus: z.record(z.enum(incidentStatuses), z.number()),
  })
  .meta({ id: "Stats" });
export const userSchema = z
  .object({
    id: z.string(),
    email: z.string(),
    displayName: z.string(),
    role: z.enum(roles),
    disabled: z.boolean(),
    createdAt: isoDate,
    lastLoginAt: isoDate.nullable(),
  })
  .meta({ id: "User" });
export const agentKeySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    prefix: z.string(),
    createdAt: isoDate,
    lastUsedAt: isoDate.nullable(),
    revokedAt: isoDate.nullable(),
  })
  .meta({ id: "AgentKey" });
export const agentKeyCreatedSchema = agentKeySchema
  .extend({ key: z.string().meta({ description: "Clé complète, affichée une seule fois" }) })
  .meta({ id: "AgentKeyCreated" });
export const auditEntrySchema = z
  .object({
    id: z.string(),
    at: isoDate,
    actorEmail: z.string().nullable(),
    action: z.string(),
    targetType: z.string(),
    targetId: z.string(),
    details: z.record(z.string(), z.unknown()),
  })
  .meta({ id: "AuditEntry" });
export const pageOf = <T extends z.ZodType>(item: T, id: string) =>
  z.object({ items: z.array(item), total: z.number(), page: z.number(), limit: z.number() }).meta({ id });
