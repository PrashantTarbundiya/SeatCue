import type { Pool, PoolClient } from 'pg';
import { AppError } from '../domain/errors.js';

export type UserRole = 'user' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  role: UserRole;
}

export interface UserAuthRecord extends PublicUser {
  passwordHash: string;
}

type Queryable = Pool | PoolClient;

function isPgUniqueViolation(error: unknown, constraintName: string): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const pgError = error as { code?: unknown; constraint?: unknown };
  return pgError.code === '23505' && pgError.constraint === constraintName;
}

/**
 * Inserts a new attendee user with default `user` role and maps duplicate email
 * constraint collisions to `EMAIL_EXISTS`.
 */
export async function createUser(
  db: Queryable,
  params: { email: string; passwordHash: string }
): Promise<PublicUser> {
  try {
    const result = await db.query<PublicUser>(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, $2, 'user')
       RETURNING id, email, role`,
      [params.email, params.passwordHash]
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error('User insertion returned no row.');
    }
    return row;
  } catch (error) {
    if (isPgUniqueViolation(error, 'users_email_unique')) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }
    throw error;
  }
}

export async function findUserByEmail(
  db: Queryable,
  email: string
): Promise<UserAuthRecord | null> {
  const result = await db.query<{
    id: string;
    email: string;
    password_hash: string;
    role: UserRole;
  }>(
    `SELECT id, email, password_hash, role
     FROM users
     WHERE email = $1`,
    [email]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role
  };
}

export async function findUserById(
  db: Queryable,
  id: string
): Promise<PublicUser | null> {
  const result = await db.query<PublicUser>(
    `SELECT id, email, role
     FROM users
     WHERE id = $1`,
    [id]
  );
  return result.rows[0] ?? null;
}
