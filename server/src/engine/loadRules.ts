import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseRuleYaml, type Rule } from "../domain/rule.js";

export interface RuleFile {
  rule: Rule;
  source: string;
  file: string;
}

/** Load and validate every `*.yaml` rule of a directory; any invalid file aborts with a precise message. */
export async function loadRuleFiles(directory: string): Promise<RuleFile[]> {
  const files = (await readdir(directory)).filter((name) => name.endsWith(".yaml") || name.endsWith(".yml")).sort();
  const rules: RuleFile[] = [];
  for (const file of files) {
    const source = await readFile(join(directory, file), "utf8");
    const result = parseRuleYaml(source);
    if (!result.ok) {
      const details = result.errors.map((e) => `${e.path || "(racine)"}${e.line ? ` ligne ${e.line}` : ""}: ${e.message}`);
      throw new Error(`règle invalide ${file}:\n  ${details.join("\n  ")}`);
    }
    rules.push({ rule: result.rule, source, file });
  }
  const ids = new Set<string>();
  for (const { rule, file } of rules) {
    if (ids.has(rule.id)) throw new Error(`identifiant de règle en double : ${rule.id} (${file})`);
    ids.add(rule.id);
  }
  return rules;
}
