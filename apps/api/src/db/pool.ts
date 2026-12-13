import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Pool, type PoolClient } from 'pg';
import { defaultLogger } from '../middleware/errorHandler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONNECTION_TIMEOUT_MS = 5000;
const LOCAL_PG_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'postgres']);
let envLoaded = false;
let sharedPool: Pool | null = null;

export interface PgConnectionConfig {
  connectionString: string;
  connectionTimeoutMillis: number;
  ssl?: { rejectUnauthorized: false };
}

/**
 * Loads environment variables from the nearest repository `.env` file without
 * overwriting variables already provided by the process environment (e.g. CI).
 */
export function loadRepoEnv(): void {
  if (envLoaded) {
    return;
  }
  envLoaded = true;

  let current = __dirname;
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(current, '.env');
    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate });
      return;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  dotenv.config();
}

/**
 * Normalizes a PostgreSQL URL to host:port/database so localhost aliases
 * targeting the same database are detected reliably.
 */
export function normalizeDatabaseIdentity(connectionString: string): string {
  const parsed = new URL(connectionString.trim());
  const rawHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const host =
    rawHost === '127.0.0.1' || rawHost === '::1' || rawHost === 'localhost'
      ? 'localhost'
      : rawHost;
  const port = parsed.port || '5432';
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  return `${host}:${port}/${dbName}`;
}

/**
 * Ensures DATABASE_URL and TEST_DATABASE_URL are both configured and never
 * target the same PostgreSQL database.
 */
export function assertDistinctDatabaseUrls(
  databaseUrl: string | undefined,
  testDatabaseUrl: string | undefined
): { databaseUrl: string; testDatabaseUrl: string } {
  const trimmedDev = databaseUrl?.trim() ?? '';
  const trimmedTest = testDatabaseUrl?.trim() ?? '';

  if (!trimmedDev) {
    throw new Error('DATABASE_URL must be configured and non-empty.');
  }
  if (!trimmedTest) {
    throw new Error('TEST_DATABASE_URL must be configured and non-empty.');
  }

  if (
    trimmedDev === trimmedTest ||
    normalizeDatabaseIdentity(trimmedDev) === normalizeDatabaseIdentity(trimmedTest)
  ) {
    throw new Error(
      'TEST_DATABASE_URL must point to a separate database from DATABASE_URL.'
    );
  }

  return { databaseUrl: trimmedDev, testDatabaseUrl: trimmedTest };
}

/**
 * Resolves the target PostgreSQL connection string and verifies test isolation
 * whenever both dev and test URLs are present.
 */
export function resolveDatabaseUrl(target: 'dev' | 'test' = 'dev'): string {
  loadRepoEnv();
  const devUrl = process.env.DATABASE_URL;
  const testUrl = process.env.TEST_DATABASE_URL;

  if (target === 'test') {
    if (devUrl?.trim()) {
      return assertDistinctDatabaseUrls(devUrl, testUrl).testDatabaseUrl;
    }
    const trimmedTest = testUrl?.trim() ?? '';
    if (!trimmedTest) {
      throw new Error('TEST_DATABASE_URL must be configured and non-empty.');
    }
    return trimmedTest;
  }

  const trimmedDev = devUrl?.trim() ?? '';
  if (!trimmedDev) {
    throw new Error('DATABASE_URL must be configured and non-empty.');
  }
  if (testUrl?.trim()) {
    assertDistinctDatabaseUrls(trimmedDev, testUrl);
  }
  return trimmedDev;
}

function resolveTlsStrategy(
  parsed: URL | null,
  databaseSsl: boolean
): { useTls: boolean; needsLibpqCompat: boolean } {
  if (!parsed) {
    return { useTls: databaseSsl, needsLibpqCompat: false };
  }

  const sslMode = parsed.searchParams.get('sslmode')?.trim().toLowerCase() ?? '';
  if (sslMode === 'disable') {
    return { useTls: false, needsLibpqCompat: false };
  }

  if (sslMode === 'require') {
    return {
      useTls: true,
      needsLibpqCompat: !parsed.searchParams.has('uselibpqcompat')
    };
  }

  if (sslMode === 'no-verify') {
    return { useTls: true, needsLibpqCompat: false };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (LOCAL_PG_HOSTS.has(hostname) && !sslMode) {
    return { useTls: false, needsLibpqCompat: false };
  }

  if (sslMode === 'verify-ca' || sslMode === 'verify-full') {
    return { useTls: false, needsLibpqCompat: false };
  }

  const isSupabaseHost =
    hostname.endsWith('.supabase.co') || hostname.endsWith('.pooler.supabase.com');

  return {
    useTls: databaseSsl || isSupabaseHost,
    needsLibpqCompat: false
  };
}

/**
 * Builds pg Pool/Client connection settings with TLS enabled for Supabase,
 * sslmode=require/no-verify, or DATABASE_SSL=true, while keeping local
 * Postgres hosts and sslmode=disable unencrypted.
 */
export function buildPgConnectionConfig(connectionString: string): PgConnectionConfig {
  const trimmed = connectionString.trim();
  const databaseSsl = process.env.DATABASE_SSL?.trim().toLowerCase() === 'true';

  let parsed: URL | null = null;
  try {
    parsed = new URL(trimmed);
  } catch {
    parsed = null;
  }

  const { useTls, needsLibpqCompat } = resolveTlsStrategy(parsed, databaseSsl);
  if (!useTls) {
    return {
      connectionString: trimmed,
      connectionTimeoutMillis: CONNECTION_TIMEOUT_MS
    };
  }

  let finalConnectionString = trimmed;
  if (parsed && needsLibpqCompat) {
    // pg-connection-string >=2.13 overrides explicit ssl options on sslmode=require
    // unless uselibpqcompat=true is present.
    parsed.searchParams.set('uselibpqcompat', 'true');
    finalConnectionString = parsed.toString();
  }

  return {
    connectionString: finalConnectionString,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    ssl: { rejectUnauthorized: false }
  };
}

export function createPool(connectionString?: string): Pool {
  const resolvedConnectionString = connectionString ?? resolveDatabaseUrl('dev');
  // Budget per replica. Keep the driver default when no limit was specified.
  const max = Number(process.env.DB_POOL_MAX?.trim() || 10);
  if (!Number.isSafeInteger(max) || max < 1) throw new Error('DB_POOL_MAX must be a positive integer.');
  const pool = new Pool({
    ...buildPgConnectionConfig(resolvedConnectionString),
    max,
    idleTimeoutMillis: 30_000,
    keepAlive: true
  });

  pool.on('error', (error: unknown) => {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    const pgCode =
      typeof error === 'object' &&
      error !== null &&
      typeof (error as { code?: unknown }).code === 'string'
        ? (error as { code: string }).code
        : undefined;
    defaultLogger.error('Idle PostgreSQL pool client error', {
      errorName,
      ...(pgCode ? { code: pgCode } : {})
    });
  });

  return pool;
}

export function getPool(): Pool {
  if (!sharedPool) {
    sharedPool = createPool();
  }
  return sharedPool;
}

export async function closePool(): Promise<void> {
  if (sharedPool) {
    const pool = sharedPool;
    sharedPool = null;
    await pool.end();
  }
}

/**
 * Executes a callback inside a single Read Committed transaction on one
 * checked-out pg client, rolling back on error and always releasing the client.
 */
export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original failure when rollback itself fails after a broken connection.
    }
    throw error;
  } finally {
    client.release();
  }
}
