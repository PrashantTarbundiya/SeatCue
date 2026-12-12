import path from 'node:path';
import { pathToFileURL } from 'node:url';
import argon2 from 'argon2';
import { Client } from 'pg';
import { buildPgConnectionConfig, loadRepoEnv, resolveDatabaseUrl } from './pool.js';

export interface SeedAdminOptions {
  connectionString?: string;
  email?: string;
  password?: string;
}

export interface SeedAdminResult {
  id: string;
  email: string;
  role: 'admin';
  created: boolean;
}

/**
 * Seeds or updates the configured admin account using Argon2id password hashing.
 * Refuses to run when ADMIN_EMAIL or ADMIN_PASSWORD is missing or blank.
 */
export async function seedAdmin(options: SeedAdminOptions = {}): Promise<SeedAdminResult> {
  loadRepoEnv();

  const rawEmail = options.email !== undefined ? options.email : process.env.ADMIN_EMAIL;
  const rawPassword =
    options.password !== undefined ? options.password : process.env.ADMIN_PASSWORD;

  const email = rawEmail?.trim().toLowerCase() ?? '';
  if (!email || !email.includes('@')) {
    throw new Error('ADMIN_EMAIL is required and must be a valid email address.');
  }

  if (!rawPassword || rawPassword.trim().length === 0) {
    throw new Error('ADMIN_PASSWORD is required and must be non-empty.');
  }

  const passwordHash = await argon2.hash(rawPassword, { type: argon2.argon2id });
  const connectionString = options.connectionString ?? resolveDatabaseUrl('dev');
  const client = new Client(buildPgConnectionConfig(connectionString));
  await client.connect();

  try {
    const result = await client.query<{
      id: string;
      email: string;
      role: 'admin';
      created: boolean;
    }>(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, $2, 'admin')
       ON CONFLICT ON CONSTRAINT users_email_unique
       DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin'
       RETURNING id, email, role, (xmax = 0) AS created`,
      [email, passwordHash]
    );

    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to upsert admin user.');
    }

    return row;
  } finally {
    await client.end();
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1]!)).href === import.meta.url;

if (isMain) {
  seedAdmin()
    .then((result) => {
      console.log(
        `Seeded admin account: ${result.email} (id=${result.id}, created=${result.created})`
      );
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Admin seed failed: ${message}`);
      process.exit(1);
    });
}
