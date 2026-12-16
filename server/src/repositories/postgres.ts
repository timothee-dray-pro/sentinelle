import type { Pool } from "pg";
import type { Rule } from "../domain/rule.js";
import type {
  AgentKeyRecord,
  AgentKeyRepository,
  AuditEntry,
  AuditRepository,
  Page,
  Role,
  RuleRepository,
  StoredRule,
  UserRecord,
  UserRepository,
} from "./types.js";

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  role: Role;
  disabled: boolean;
  created_at: Date;
  last_login_at: Date | null;
}

const toUser = (row: UserRow): UserRecord => ({
  id: row.id,
  email: row.email,
  displayName: row.display_name,
  passwordHash: row.password_hash,
  role: row.role,
  disabled: row.disabled,
  createdAt: row.created_at,
  lastLoginAt: row.last_login_at,
});

export class PgUserRepository implements UserRepository {
  constructor(private readonly pool: Pool) {}

  async findByEmail(email: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query<UserRow>("SELECT * FROM users WHERE lower(email) = lower($1)", [email]);
    return rows[0] ? toUser(rows[0]) : null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query<UserRow>("SELECT * FROM users WHERE id = $1", [id]);
    return rows[0] ? toUser(rows[0]) : null;
  }

  async list(): Promise<UserRecord[]> {
    const { rows } = await this.pool.query<UserRow>("SELECT * FROM users ORDER BY email");
    return rows.map(toUser);
  }

  async create(user: Pick<UserRecord, "email" | "displayName" | "passwordHash" | "role">): Promise<UserRecord> {
    const { rows } = await this.pool.query<UserRow>(
      "INSERT INTO users (email, display_name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *",
      [user.email, user.displayName, user.passwordHash, user.role],
    );
    return toUser(rows[0] as UserRow);
  }

  async update(id: string, patch: Partial<Pick<UserRecord, "displayName" | "passwordHash" | "role" | "disabled">>): Promise<UserRecord | null> {
    const { rows } = await this.pool.query<UserRow>(
      `UPDATE users SET
         display_name = COALESCE($2, display_name),
         password_hash = COALESCE($3, password_hash),
         role = COALESCE($4::user_role, role),
         disabled = COALESCE($5, disabled)
       WHERE id = $1 RETURNING *`,
      [id, patch.displayName ?? null, patch.passwordHash ?? null, patch.role ?? null, patch.disabled ?? null],
    );
    return rows[0] ? toUser(rows[0]) : null;
  }

  async touchLogin(id: string): Promise<void> {
    await this.pool.query("UPDATE users SET last_login_at = now() WHERE id = $1", [id]);
  }

  async count(): Promise<number> {
    const { rows } = await this.pool.query<{ count: string }>("SELECT count(*) FROM users");
    return Number(rows[0]?.count ?? 0);
  }
}

interface RuleRow {
  id: string;
  definition: Rule;
  source_yaml: string;
  version: number;
  updated_at: Date;
  updated_by: string | null;
}

const toRule = (row: RuleRow): StoredRule => ({
  id: row.id,
  definition: row.definition,
  sourceYaml: row.source_yaml,
  version: row.version,
  updatedAt: row.updated_at,
  updatedBy: row.updated_by,
});

export class PgRuleRepository implements RuleRepository {
  constructor(private readonly pool: Pool) {}

  async list(): Promise<StoredRule[]> {
    const { rows } = await this.pool.query<RuleRow>("SELECT * FROM rules ORDER BY id");
    return rows.map(toRule);
  }

  async get(id: string): Promise<StoredRule | null> {
    const { rows } = await this.pool.query<RuleRow>("SELECT * FROM rules WHERE id = $1", [id]);
    return rows[0] ? toRule(rows[0]) : null;
  }

  async insertIfMissing(rule: Omit<StoredRule, "version" | "updatedAt">): Promise<boolean> {
    const result = await this.pool.query(
      "INSERT INTO rules (id, definition, source_yaml, updated_by) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING",
      [rule.id, JSON.stringify(rule.definition), rule.sourceYaml, rule.updatedBy],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async update(id: string, rule: Pick<StoredRule, "definition" | "sourceYaml" | "updatedBy">): Promise<StoredRule | null> {
    const { rows } = await this.pool.query<RuleRow>(
      `UPDATE rules SET definition = $2, source_yaml = $3, updated_by = $4, version = version + 1, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, JSON.stringify(rule.definition), rule.sourceYaml, rule.updatedBy],
    );
    return rows[0] ? toRule(rows[0]) : null;
  }
}

interface AgentKeyRow {
  id: string;
  name: string;
  prefix: string;
  key_hash: string;
  created_at: Date;
  created_by: string | null;
  last_used_at: Date | null;
  revoked_at: Date | null;
}

const toKey = (row: AgentKeyRow): AgentKeyRecord => ({
  id: row.id,
  name: row.name,
  prefix: row.prefix,
  keyHash: row.key_hash,
  createdAt: row.created_at,
  createdBy: row.created_by,
  lastUsedAt: row.last_used_at,
  revokedAt: row.revoked_at,
});

export class PgAgentKeyRepository implements AgentKeyRepository {
  constructor(private readonly pool: Pool) {}

  async create(key: Pick<AgentKeyRecord, "name" | "prefix" | "keyHash" | "createdBy">): Promise<AgentKeyRecord> {
    const { rows } = await this.pool.query<AgentKeyRow>(
      "INSERT INTO agent_keys (name, prefix, key_hash, created_by) VALUES ($1, $2, $3, $4) RETURNING *",
      [key.name, key.prefix, key.keyHash, key.createdBy],
    );
    return toKey(rows[0] as AgentKeyRow);
  }

  async findByPrefix(prefix: string): Promise<AgentKeyRecord | null> {
    const { rows } = await this.pool.query<AgentKeyRow>("SELECT * FROM agent_keys WHERE prefix = $1", [prefix]);
    return rows[0] ? toKey(rows[0]) : null;
  }

  async list(): Promise<AgentKeyRecord[]> {
    const { rows } = await this.pool.query<AgentKeyRow>("SELECT * FROM agent_keys ORDER BY created_at DESC");
    return rows.map(toKey);
  }

  async revoke(id: string): Promise<AgentKeyRecord | null> {
    const { rows } = await this.pool.query<AgentKeyRow>(
      "UPDATE agent_keys SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1 RETURNING *",
      [id],
    );
    return rows[0] ? toKey(rows[0]) : null;
  }

  async touch(id: string): Promise<void> {
    await this.pool.query("UPDATE agent_keys SET last_used_at = now() WHERE id = $1", [id]);
  }

  async count(): Promise<number> {
    const { rows } = await this.pool.query<{ count: string }>("SELECT count(*) FROM agent_keys");
    return Number(rows[0]?.count ?? 0);
  }
}

interface AuditRow {
  id: string;
  at: Date;
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown>;
}

const toAudit = (row: AuditRow): AuditEntry => ({
  id: row.id,
  at: row.at,
  actorId: row.actor_id,
  actorEmail: row.actor_email,
  action: row.action,
  targetType: row.target_type,
  targetId: row.target_id,
  details: row.details,
});

export class PgAuditRepository implements AuditRepository {
  constructor(private readonly pool: Pool) {}

  async record(entry: Omit<AuditEntry, "id" | "at">): Promise<AuditEntry> {
    const { rows } = await this.pool.query<AuditRow>(
      `INSERT INTO audit_log (actor_id, actor_email, action, target_type, target_id, details)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [entry.actorId, entry.actorEmail, entry.action, entry.targetType, entry.targetId, JSON.stringify(entry.details)],
    );
    return toAudit(rows[0] as AuditRow);
  }

  async list(page: number, limit: number): Promise<Page<AuditEntry>> {
    const [{ rows }, count] = await Promise.all([
      this.pool.query<AuditRow>("SELECT * FROM audit_log ORDER BY at DESC, id DESC LIMIT $1 OFFSET $2", [limit, (page - 1) * limit]),
      this.pool.query<{ count: string }>("SELECT count(*) FROM audit_log"),
    ]);
    return { items: rows.map(toAudit), total: Number(count.rows[0]?.count ?? 0) };
  }
}
