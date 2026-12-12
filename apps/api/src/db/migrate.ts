import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from 'pg';
import {
  assertDistinctDatabaseUrls,
  buildPgConnectionConfig,
  loadRepoEnv,
  resolveDatabaseUrl
} from './pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

export interface MigrateOptions {
  target?: 'dev' | 'test';
  connectionString?: string;
  migrationsDir?: string;
}

export interface MigrateResult {
  applied: string[];
  skipped: string[];
}

/**
 * Applies pending SQL migration files in lexicographical order inside
 * per-migration transactions and records each version in `schema_migrations`.
 */
export async function runMigrations(options: MigrateOptions = {}): Promise<MigrateResult> {
  loadRepoEnv();
  const target = options.target ?? 'dev';

  let connectionString: string;
  if (options.connectionString) {
    connectionString = options.connectionString;
    if (target === 'test' && process.env.DATABASE_URL?.trim()) {
      assertDistinctDatabaseUrls(process.env.DATABASE_URL, connectionString);
    }
  } else {
    connectionString = resolveDatabaseUrl(target);
  }

  const migrationsDir = options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR;
  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
  const migrationFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const client = new Client(buildPgConnectionConfig(connectionString));
  await client.connect();

  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
      )
    `);

    const appliedRes = await client.query<{ version: string }>(
      'SELECT version FROM schema_migrations'
    );
    const appliedVersions = new Set(appliedRes.rows.map((row) => row.version));

    for (const fileName of migrationFiles) {
      if (appliedVersions.has(fileName)) {
        skipped.push(fileName);
        continue;
      }

      const sql = await fs.readFile(path.join(migrationsDir, fileName), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (version) VALUES ($1)',
          [fileName]
        );
        await client.query('COMMIT');
        applied.push(fileName);
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Preserve migration error.
        }
        throw error;
      }
    }
  } finally {
    await client.end();
  }

  return { applied, skipped };
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1]!)).href === import.meta.url;

if (isMain) {
  const isTestTarget = process.argv.includes('--test');
  const target = isTestTarget ? 'test' : 'dev';
  runMigrations({ target })
    .then((result) => {
      console.log(
        `Migrations (${target}) complete: applied=[${result.applied.join(', ')}], skipped=[${result.skipped.join(', ')}]`
      );
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Migration failed: ${message}`);
      process.exit(1);
    });
}
