import type { Alert } from "../domain/alert.js";
import type { AgentKeyRecord, UserRecord } from "../repositories/types.js";

export function serializeAlert(alert: Alert) {
  const { eventIds, createdAt: _c, updatedAt: _u, ...rest } = alert;
  return { ...rest, eventCount: eventIds.length };
}

export function serializeUser(user: UserRecord) {
  const { passwordHash: _hash, ...rest } = user;
  return rest;
}

export function serializeAgentKey(key: AgentKeyRecord) {
  const { keyHash: _hash, createdBy: _by, ...rest } = key;
  return rest;
}
