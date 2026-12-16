import { isIP } from "node:net";
import { z } from "zod";
import "./zod-locale.js";

/** IPv4 or IPv6 address (a refined string, documented as a single OpenAPI type). */
export const ipAddressSchema = z
  .string()
  .max(45)
  .refine((value) => isIP(value) !== 0, "adresse IP invalide")
  .meta({ description: "Adresse IPv4 ou IPv6", example: "203.0.113.7" });

export const eventSources = ["web", "auth", "app"] as const;
export type EventSource = (typeof eventSources)[number];
export type MetaValue = string | number | boolean | null;

const metaValueSchema = z.union([z.string().max(2048), z.number(), z.boolean(), z.null()]);

/** Common event schema `{timestamp, source, host, ip, user, action, status, path, raw}` (mirrors agent/models.py). */
export const eventInputSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9._:-]+$/)
      .optional(),
    timestamp: z.iso.datetime({ offset: true }),
    source: z.enum(eventSources),
    host: z.string().min(1).max(255),
    ip: ipAddressSchema.nullish(),
    user: z.string().max(255).nullish(),
    action: z.string().min(1).max(64),
    status: z.string().min(1).max(32),
    path: z.string().max(4096).nullish(),
    raw: z.string().max(8192),
    meta: z
      .record(z.string().max(64), metaValueSchema)
      .refine((meta) => Object.keys(meta).length <= 50, "50 clés maximum dans meta")
      .optional(),
  })
  .strict()
  .meta({ id: "EventInput", description: "Événement normalisé envoyé par l'agent" });

export const ingestBatchSchema = z
  .object({ events: z.array(eventInputSchema).min(1).max(500) })
  .strict()
  .meta({ id: "IngestBatch" });

export type EventInput = z.infer<typeof eventInputSchema>;

export interface SecurityEvent {
  id: string;
  timestamp: Date;
  source: EventSource;
  host: string;
  ip: string | null;
  user: string | null;
  action: string;
  status: string;
  path: string | null;
  raw: string;
  meta: Record<string, MetaValue>;
}

export function toSecurityEvent(input: EventInput, makeId: () => string): SecurityEvent {
  return {
    id: input.id ?? makeId(),
    timestamp: new Date(input.timestamp),
    source: input.source,
    host: input.host,
    ip: input.ip ?? null,
    user: input.user ?? null,
    action: input.action,
    status: input.status,
    path: input.path ?? null,
    raw: input.raw,
    meta: input.meta ?? {},
  };
}
