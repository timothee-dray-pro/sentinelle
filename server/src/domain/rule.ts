import { BlockList, isIP } from "node:net";
import { LineCounter, parseDocument, isNode } from "yaml";
import { z } from "zod";
import "./zod-locale.js";

export const severities = ["low", "medium", "high", "critical"] as const;
export type Severity = (typeof severities)[number];
export const severityRank: Record<Severity, number> = { low: 0, medium: 1, high: 2, critical: 3 };

export const ruleFields = ["source", "host", "ip", "user", "action", "status", "path", "raw"] as const;
export const operators = ["equals", "not_equals", "in", "not_in", "regex", "cidr", "exists"] as const;
export const transforms = ["lower", "urldecode"] as const;
export const groupByFields = ["ip", "user", "host"] as const;
export type GroupBy = (typeof groupByFields)[number];

const MAX_REGEX_LENGTH = 512;

const fieldSchema = z.union([z.enum(ruleFields), z.string().regex(/^meta\.[A-Za-z0-9_]{1,64}$/, "champ meta.<nom> invalide")]);

export function compileRegex(pattern: string): RegExp {
  const insensitive = pattern.startsWith("(?i)");
  return new RegExp(insensitive ? pattern.slice(4) : pattern, insensitive ? "iu" : "u");
}

export function parseCidr(value: string): { address: string; prefix: number; family: "ipv4" | "ipv6" } | null {
  const [address, prefixText] = value.split("/");
  if (!address || prefixText === undefined || !/^\d{1,3}$/.test(prefixText)) return null;
  const version = isIP(address);
  const prefix = Number(prefixText);
  if (version === 4 && prefix <= 32) return { address, prefix, family: "ipv4" };
  if (version === 6 && prefix <= 128) return { address, prefix, family: "ipv6" };
  return null;
}

export function buildBlockList(cidrs: string[]): BlockList {
  const list = new BlockList();
  for (const cidr of cidrs) {
    const parsed = parseCidr(cidr);
    if (parsed) list.addSubnet(parsed.address, parsed.prefix, parsed.family);
  }
  return list;
}

const clauseSchema = z
  .object({
    field: fieldSchema,
    op: z.enum(operators),
    value: z.union([z.string().max(MAX_REGEX_LENGTH), z.number(), z.boolean(), z.array(z.string().max(256)).min(1).max(200)]).optional(),
    transform: z.array(z.enum(transforms)).max(4).optional(),
  })
  .strict()
  .superRefine((clause, ctx) => {
    const { op, value } = clause;
    const issue = (message: string) => {
      ctx.addIssue({ code: "custom", path: ["value"], message });
    };
    if (op === "exists") {
      if (value !== undefined && typeof value !== "boolean") issue("`exists` attend true ou false");
      return;
    }
    if (value === undefined) {
      issue(`l'opérateur \`${op}\` exige une valeur`);
      return;
    }
    if ((op === "in" || op === "not_in") && !Array.isArray(value)) issue(`\`${op}\` attend une liste`);
    if (op === "regex") {
      if (typeof value !== "string") {
        issue("`regex` attend une chaîne");
        return;
      }
      try {
        compileRegex(value);
      } catch (error) {
        issue(`expression régulière invalide : ${(error as Error).message}`);
      }
    }
    if (op === "cidr") {
      const list = Array.isArray(value) ? value : [String(value)];
      for (const cidr of list) if (!parseCidr(cidr)) issue(`plage CIDR invalide : ${cidr}`);
    }
  });

const filterSchema = z
  .object({ all: z.array(clauseSchema).max(20).optional(), any: z.array(clauseSchema).max(20).optional() })
  .strict()
  .refine((filter) => (filter.all?.length ?? 0) + (filter.any?.length ?? 0) > 0, "un filtre doit contenir au moins une clause (`all` ou `any`)");

const conditionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("match"), where: filterSchema }).strict(),
  z.object({ type: z.literal("threshold"), where: filterSchema }).strict(),
  z.object({ type: z.literal("distinct"), where: filterSchema, field: fieldSchema }).strict(),
  z.object({ type: z.literal("sequence"), where: filterSchema, then: filterSchema }).strict(),
]);

export const ruleSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/, "identifiant en minuscules, chiffres et tirets"),
    title: z.string().min(3).max(120),
    description: z.string().max(2000).optional(),
    severity: z.enum(severities),
    technique: z.string().regex(/^T\d{4}(\.\d{3})?$/, "identifiant MITRE ATT&CK attendu (ex. T1110 ou T1110.003)"),
    enabled: z.boolean().default(true),
    condition: conditionSchema,
    threshold: z.number().int().min(1).max(10_000).default(1),
    window: z.number().int().min(1).max(86_400).default(60),
    group_by: z.enum(groupByFields).default("ip"),
    cooldown: z.number().int().min(0).max(86_400).optional(),
    references: z.array(z.url()).max(10).optional(),
  })
  .strict()
  .meta({ id: "Rule", description: "Règle de détection (voir docs/decisions/0004-format-des-regles-yaml.md)" });

export type Rule = z.output<typeof ruleSchema>;
export type RuleFilter = z.output<typeof filterSchema>;
export type RuleClause = z.output<typeof clauseSchema>;

export interface RuleValidationError {
  path: string;
  message: string;
  line?: number;
}

export type RuleParseResult = { ok: true; rule: Rule } | { ok: false; errors: RuleValidationError[] };

/** Parse and validate a YAML rule; errors carry the YAML line when it can be located. */
export function parseRuleYaml(source: string): RuleParseResult {
  const lineCounter = new LineCounter();
  const doc = parseDocument(source, { lineCounter, prettyErrors: true, uniqueKeys: true });
  if (doc.errors.length > 0) {
    return {
      ok: false,
      errors: doc.errors.map((error) => ({
        path: "",
        message: `YAML invalide : ${error.message.split("\n")[0] ?? error.code}`,
        line: error.linePos?.[0].line,
      })),
    };
  }
  const result = ruleSchema.safeParse(doc.toJS());
  if (result.success) return { ok: true, rule: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => {
      const path = issue.path.map(String);
      let line: number | undefined;
      for (let depth = path.length; depth >= 0 && line === undefined; depth -= 1) {
        const node = doc.getIn(issue.path.slice(0, depth).map((p) => (typeof p === "symbol" ? String(p) : p)), true);
        if (isNode(node) && node.range) line = lineCounter.linePos(node.range[0]).line;
      }
      return { path: path.join("."), message: issue.message, ...(line !== undefined ? { line } : {}) };
    }),
  };
}
