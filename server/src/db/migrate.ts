import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

/** Applies `db/migrations/NNN_*.sql` in order, each in its own transaction, recorded in `schema_migrations`. */
export async function migrate(pool: pg.Pool, directory: string, log: (message: string) => void = () => undefined): Promise<string[]> {
  await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const files = (await readdir(directory)).filter((file) => /^\d+_.+\.sql$/.test(file)).sort();
  const { rows } = await pool.query<{ version: string }>("SELECT version FROM schema_migrations");
  const done = new Set(rows.map((row) => row.version));
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(join(directory, file), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(727274)"); // one migrator at a time
      const again = await client.query("SELECT 1 FROM schema_migrations WHERE version = $1", [file]);
      if (again.rowCount === 0) {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [file]);
        applied.push(file);
        log(`migration appliquée : ${file}`);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  return applied;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  void migrate(pool, resolve(process.env.MIGRATIONS_DIR ?? "../db/migrations"), console.log)
    .then((applied) => {
      console.log(applied.length ? `${applied.length} migration(s) appliquée(s)` : "base à jour");
    })
    .finally(() => void pool.end());
}
