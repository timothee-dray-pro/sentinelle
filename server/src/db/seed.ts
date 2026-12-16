import type { Config } from "../config.js";
import { loadRuleFiles } from "../engine/loadRules.js";
import type { Repositories, Role } from "../repositories/types.js";
import { hashAgentKey, parseAgentKey } from "../security/agentKeys.js";
import { hashPassword } from "../security/passwords.js";

export interface SeedReport {
  users: string[];
  agentKey: boolean;
  rules: string[];
}

/**
 * Idempotent seed: demo accounts from the environment (only if the e-mail is unknown), the bootstrap
 * agent key (only if no key exists), and YAML rules missing from the database (never overwritten).
 */
export async function seed(repos: Repositories, config: Config): Promise<SeedReport> {
  const report: SeedReport = { users: [], agentKey: false, rules: [] };
  const accounts: [string | undefined, string | undefined, Role, string][] = [
    [config.ADMIN_EMAIL, config.ADMIN_PASSWORD, "admin", "Administratrice"],
    [config.ANALYST_EMAIL, config.ANALYST_PASSWORD, "analyst", "Analyste SOC"],
    [config.READER_EMAIL, config.READER_PASSWORD, "reader", "Lecteur"],
  ];
  for (const [email, password, role, displayName] of accounts) {
    if (!email || !password || (await repos.users.findByEmail(email))) continue;
    await repos.users.create({ email, displayName, role, passwordHash: await hashPassword(password) });
    report.users.push(email);
  }

  if (config.AGENT_BOOTSTRAP_KEY && (await repos.agentKeys.count()) === 0) {
    const parsed = parseAgentKey(config.AGENT_BOOTSTRAP_KEY);
    if (parsed) {
      await repos.agentKeys.create({ name: "agent docker-compose (initiale)", prefix: parsed.prefix, keyHash: hashAgentKey(config.AGENT_BOOTSTRAP_KEY), createdBy: null });
      report.agentKey = true;
    }
  }

  for (const { rule, source } of await loadRuleFiles(config.RULES_DIR)) {
    if (await repos.rules.insertIfMissing({ id: rule.id, definition: rule, sourceYaml: source, updatedBy: null })) report.rules.push(rule.id);
  }
  return report;
}
