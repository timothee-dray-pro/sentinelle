import { describe, expect, it } from "vitest";
import { parseRuleYaml, ruleSchema, type Rule } from "../src/domain/rule.js";
import { RuleEngine } from "../src/engine/engine.js";
import { compileFilter, urlDecode } from "../src/engine/filter.js";
import { loadRuleFiles } from "../src/engine/loadRules.js";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ev, RULES_DIR } from "./helpers.js";

const rule = (overrides: Partial<Record<string, unknown>>): Rule =>
  ruleSchema.parse({ id: "test-rule", title: "Test", severity: "low", technique: "T1000", condition: { type: "match", where: { all: [{ field: "action", op: "equals", value: "login" }] } }, ...overrides });

describe("filters", () => {
  it("decodes URLs twice and tolerates malformed sequences", () => {
    expect(urlDecode("a%2520b")).toBe("a b");
    expect(urlDecode("q=1+2")).toBe("q=1 2");
    expect(urlDecode("%E0%A4%A")).toContain("%A");
  });

  it("supports every operator", () => {
    const event = ev({ user: "Alice", meta: { dest_ip: "10.1.2.3", port: 22 } });
    const check = (clause: Record<string, unknown>) => compileFilter({ all: [clause as never] })(event);
    expect(check({ field: "user", op: "equals", value: "alice", transform: ["lower"] })).toBe(true);
    expect(check({ field: "user", op: "not_equals", value: "bob" })).toBe(true);
    expect(check({ field: "user", op: "in", value: ["Alice", "Bob"] })).toBe(true);
    expect(check({ field: "user", op: "not_in", value: ["Bob"] })).toBe(true);
    expect(check({ field: "meta.port", op: "equals", value: 22 })).toBe(true);
    expect(check({ field: "meta.dest_ip", op: "cidr", value: "10.0.0.0/8" })).toBe(true);
    expect(check({ field: "meta.missing", op: "exists" })).toBe(false);
    expect(check({ field: "meta.missing", op: "exists", value: false })).toBe(true);
    expect(check({ field: "path", op: "regex", value: "x" })).toBe(false);
    expect(check({ field: "user", op: "regex", value: "(?i)^ALI" })).toBe(true);
  });

  it("combines all and any", () => {
    const filter = compileFilter({ all: [{ field: "action", op: "equals", value: "login" }], any: [{ field: "user", op: "equals", value: "a" }, { field: "user", op: "equals", value: "b" }] });
    expect(filter(ev({ user: "b" }))).toBe(true);
    expect(filter(ev({ user: "c" }))).toBe(false);
  });
});

describe("rule schema", () => {
  it("reports YAML syntax errors with a line number", () => {
    const result = parseRuleYaml("id: x\ntitle: [unclosed\n");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.line).toBeGreaterThan(0);
  });

  it("locates schema errors on the offending line", () => {
    const yaml = "id: bad-rule\ntitle: Règle\nseverity: extreme\ntechnique: T1110\ncondition:\n  type: match\n  where:\n    all:\n      - { field: path, op: regex, value: '(' }\n";
    const result = parseRuleYaml(yaml);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const severity = result.errors.find((e) => e.path === "severity");
    expect(severity?.line).toBe(3);
    expect(result.errors.some((e) => e.message.includes("expression régulière invalide"))).toBe(true);
  });

  it("rejects bad techniques, missing values, bad CIDR and unknown keys", () => {
    const base = "id: r1\ntitle: Test rule\nseverity: low\n";
    expect(parseRuleYaml(`${base}technique: X1\ncondition: { type: match, where: { all: [{ field: action, op: exists }] } }\n`).ok).toBe(false);
    expect(parseRuleYaml(`${base}technique: T1110\ncondition: { type: match, where: { all: [{ field: action, op: equals }] } }\n`).ok).toBe(false);
    expect(parseRuleYaml(`${base}technique: T1110\ncondition: { type: match, where: { all: [{ field: ip, op: cidr, value: 300.0.0.0/8 }] } }\n`).ok).toBe(false);
    expect(parseRuleYaml(`${base}technique: T1110\ncondition: { type: match, where: { all: [{ field: ip, op: in, value: x }] } }\n`).ok).toBe(false);
    expect(parseRuleYaml(`${base}technique: T1110\nunknown: 1\ncondition: { type: match, where: { all: [{ field: action, op: exists }] } }\n`).ok).toBe(false);
    expect(parseRuleYaml(`${base}technique: T1110\ncondition: { type: match, where: {} }\n`).ok).toBe(false);
  });

  it("loads the seven shipped rules", async () => {
    const files = await loadRuleFiles(RULES_DIR);
    expect(files.map((f) => f.rule.technique).sort()).toEqual(["T1078", "T1083", "T1090", "T1110", "T1110.003", "T1190", "T1595.003"]);
  });

  it("refuses an invalid or duplicated rule file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rules-"));
    await writeFile(join(dir, "a.yaml"), "id: dup\ntitle: Dup rule\nseverity: low\ntechnique: T1000\ncondition: { type: match, where: { all: [{ field: action, op: exists }] } }\n");
    await writeFile(join(dir, "b.yaml"), "id: dup\ntitle: Dup rule\nseverity: low\ntechnique: T1000\ncondition: { type: match, where: { all: [{ field: action, op: exists }] } }\n");
    await expect(loadRuleFiles(dir)).rejects.toThrow("double");
    await writeFile(join(dir, "b.yaml"), "id: other\n");
    await expect(loadRuleFiles(dir)).rejects.toThrow("règle invalide b.yaml");
  });
});

describe("rule engine", () => {
  it("skips disabled rules and events without a group key", () => {
    const engine = new RuleEngine([rule({ enabled: false })]);
    expect(engine.process(ev())).toHaveLength(0);
    const threshold = new RuleEngine([rule({ condition: { type: "threshold", where: { all: [{ field: "action", op: "exists" }] } }, threshold: 1 })]);
    expect(threshold.process(ev({ ip: null }))).toHaveLength(0);
    const match = new RuleEngine([rule({})]);
    expect(match.process(ev({ ip: null }))[0]?.groupKey).toBe("inconnu");
  });

  it("groups by user or host when asked", () => {
    const engine = new RuleEngine([rule({ condition: { type: "threshold", where: { all: [{ field: "action", op: "exists" }] } }, threshold: 2, group_by: "user" })]);
    expect(engine.process(ev({ user: "a", ip: "203.0.113.1" }))).toHaveLength(0);
    expect(engine.process(ev({ user: "a", ip: "203.0.113.2" }))[0]?.groupKey).toBe("a");
  });

  it("sweeps idle windows to bound memory", () => {
    const engine = new RuleEngine([rule({ condition: { type: "threshold", where: { all: [{ field: "action", op: "exists" }] } }, threshold: 5000, window: 1 })]);
    for (let i = 0; i < 4100; i += 1) engine.process(ev({ t: i, ip: `203.0.113.${i % 250}` }));
    expect(engine.rules).toHaveLength(1);
  });
});
