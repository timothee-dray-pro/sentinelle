import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const KEY_PATTERN = /^snt_([A-Za-z0-9]{8})_([A-Za-z0-9_-]{32,})$/;

export interface GeneratedKey {
  key: string;
  prefix: string;
  hash: string;
}

export function hashAgentKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

/** `snt_<prefix>_<secret>`: 32 random bytes of secret (base64url), prefix used for lookup only (ADR 0013). */
export function generateAgentKey(): GeneratedKey {
  const prefix = randomBytes(6).toString("base64url").replace(/[-_]/g, "x").slice(0, 8);
  const key = `snt_${prefix}_${randomBytes(32).toString("base64url")}`;
  return { key, prefix, hash: hashAgentKey(key) };
}

export function parseAgentKey(key: string): { prefix: string } | null {
  const match = KEY_PATTERN.exec(key);
  return match?.[1] ? { prefix: match[1] } : null;
}

export function agentKeyMatches(key: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashAgentKey(key), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
