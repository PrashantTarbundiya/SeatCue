import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import type { Pool } from 'pg';
import { AppError } from '../domain/errors.js';
import type { LoginInput, RegisterInput } from '../domain/validation.js';
import {
  createUser,
  findUserByEmail,
  type PublicUser
} from '../repositories/userRepository.js';

export interface JwtSigningConfig {
  secret: string;
  issuer: string;
  audience: string;
  expiresInSeconds: number;
}

export interface LoginResult {
  accessToken: string;
  expiresIn: number;
  user: PublicUser;
}

const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password.';

/**
 * Registers a regular user account with an Argon2id password hash.
 */
export async function registerUser(
  pool: Pool,
  input: RegisterInput
): Promise<{ user: PublicUser }> {
  const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
  const user = await createUser(pool, {
    email: input.email,
    passwordHash
  });
  return { user };
}

/**
 * Verifies user credentials against Argon2id hashes and issues an HS256 JWT.
 */
export async function loginUser(
  pool: Pool,
  input: LoginInput,
  jwtConfig: JwtSigningConfig
): Promise<LoginResult> {
  const userRecord = await findUserByEmail(pool, input.email);
  if (!userRecord) {
    throw new AppError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
  }

  const matches = await argon2.verify(userRecord.passwordHash, input.password);
  if (!matches) {
    throw new AppError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
  }

  const user: PublicUser = {
    id: userRecord.id,
    email: userRecord.email,
    role: userRecord.role
  };

  const accessToken = jwt.sign(
    { sub: user.id, role: user.role },
    jwtConfig.secret,
    {
      algorithm: 'HS256',
      issuer: jwtConfig.issuer,
      audience: jwtConfig.audience,
      expiresIn: jwtConfig.expiresInSeconds
    }
  );

  return {
    accessToken,
    expiresIn: jwtConfig.expiresInSeconds,
    user
  };
}
