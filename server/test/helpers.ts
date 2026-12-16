import { fileURLToPath } from "node:url";
import type { SecurityEvent } from "../src/domain/event.js";
import type { Rule } from "../src/domain/rule.js";
import { RuleEngine, type Detection } from "../src/engine/engine.js";
import { loadRuleFiles } from "../src/engine/loadRules.js";

export const RULES_DIR = fileURLToPath(new URL("../rules", import.meta.url));
export const BASE_TIME = Date.parse("2026-12-16T10:00:00Z");

let counter = 0;

export function ev(partial: Partial<Omit<SecurityEvent, "timestamp">> & { t?: number } = {}): SecurityEvent {
  const { t = 0, ...rest } = partial;
  counter += 1;
  return {
    id: `e${counter}`,
    timestamp: new Date(BASE_TIME + t * 1000),
    source: "auth",
    host: "web-01",
    ip: "203.0.113.7",
    user: null,
    action: "login",
    status: "failure",
    path: null,
    raw: "raw line",
    meta: {},
    ...rest,
  };
}

export async function loadRule(id: string): Promise<Rule> {
  const files = await loadRuleFiles(RULES_DIR);
  const found = files.find((file) => file.rule.id === id);
  if (!found) throw new Error(`rule ${id} not found`);
  return found.rule;
}

export function run(rule: Rule, events: SecurityEvent[]): Detection[] {
  const engine = new RuleEngine([rule]);
  return events.flatMap((event) => engine.process(event));
}

export function web(path: string, extra: Partial<SecurityEvent> & { t?: number } = {}): SecurityEvent {
  return ev({ source: "web", action: "http_request", status: "200", path, ...extra });
}
