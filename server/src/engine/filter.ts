import type { MetaValue, SecurityEvent } from "../domain/event.js";
import { buildBlockList, compileRegex, type RuleClause, type RuleFilter } from "../domain/rule.js";

export type EventPredicate = (event: SecurityEvent) => boolean;

/** URL-decodes up to two times (double encoding), treating `+` as a space; never throws. */
export function urlDecode(value: string): string {
  let current = value;
  for (let pass = 0; pass < 2; pass += 1) {
    const replaced = current.replace(/\+/g, " ");
    let decoded: string;
    try {
      decoded = decodeURIComponent(replaced);
    } catch {
      decoded = replaced.replace(/%([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    }
    if (decoded === current) break;
    current = decoded;
  }
  return current;
}

export function readField(event: SecurityEvent, field: string): MetaValue | undefined {
  if (field.startsWith("meta.")) return event.meta[field.slice(5)];
  return (event as unknown as Record<string, MetaValue | undefined>)[field];
}

function applyTransforms(value: string, transforms: RuleClause["transform"]): string {
  let result = value;
  for (const transform of transforms ?? []) result = transform === "lower" ? result.toLowerCase() : urlDecode(result);
  return result;
}

function compileClause(clause: RuleClause): EventPredicate {
  const { field, op, value, transform } = clause;
  const prepare = (raw: MetaValue | undefined): string | null =>
    raw === null || raw === undefined ? null : applyTransforms(String(raw), transform);

  switch (op) {
    case "exists": {
      const expected = value !== false;
      return (event) => {
        const raw = readField(event, field);
        return (raw !== null && raw !== undefined && raw !== "") === expected;
      };
    }
    case "equals":
    case "not_equals": {
      const target = applyTransforms(String(value), transform);
      const negate = op === "not_equals";
      return (event) => (prepare(readField(event, field)) === target) !== negate;
    }
    case "in":
    case "not_in": {
      const list = new Set((Array.isArray(value) ? value : [String(value)]).map((v) => applyTransforms(v, transform)));
      const negate = op === "not_in";
      return (event) => {
        const current = prepare(readField(event, field));
        return (current !== null && list.has(current)) !== negate;
      };
    }
    case "regex": {
      const regex = compileRegex(String(value));
      return (event) => {
        const current = prepare(readField(event, field));
        return current !== null && regex.test(current);
      };
    }
    case "cidr": {
      const blockList = buildBlockList(Array.isArray(value) ? value : [String(value)]);
      return (event) => {
        const current = readField(event, field);
        if (typeof current !== "string") return false;
        const family = current.includes(":") ? "ipv6" : "ipv4";
        try {
          return blockList.check(current, family);
        } catch {
          return false;
        }
      };
    }
  }
}

/** `all` clauses must all match; when `any` is present, at least one of its clauses must match too. */
export function compileFilter(filter: RuleFilter): EventPredicate {
  const all = (filter.all ?? []).map(compileClause);
  const any = (filter.any ?? []).map(compileClause);
  return (event) => all.every((predicate) => predicate(event)) && (any.length === 0 || any.some((p) => p(event)));
}
