import { loadRepoEnv } from './db/pool.js';

export type TrustProxySetting = boolean | number | string;

export interface AppConfig {
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
  jwtExpiresInSeconds: number;
  port: number;
  host?: string;
  trustProxy: TrustProxySetting;
  corsOrigin: string | string[];
  registerRateLimitWindowMs: number;
  registerRateLimitMax: number;
  loginRateLimitWindowMs: number;
  loginRateLimitMax: number;
  reservationOnly: boolean;
  razorpayKeyId: string | null;
  razorpayKeySecret: string | null;
}

export function parseHost(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseTrustProxy(raw: string | undefined): TrustProxySetting {
  if (raw === undefined) {
    return false;
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return false;
  }

  const lower = trimmed.toLowerCase();
  if (lower === 'true') {
    return true;
  }
  if (lower === 'false') {
    return false;
  }

  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const hopCount = Number(trimmed);
    if (!Number.isSafeInteger(hopCount) || hopCount <= 0) {
      throw new Error(
        'TRUST_PROXY numeric hop count must be a positive integer.'
      );
    }
    return hopCount;
  }

  const entries = trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) {
    throw new Error('TRUST_PROXY must not be an empty list.');
  }
  return entries.join(', ');
}

function parseOptionalSecretOrId(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parsePositiveInt(raw: string | undefined, fallback: number, envName: string): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${envName} must be a positive integer.`);
  }
  return value;
}

function normalizeCorsOriginEntries(entries: readonly string[]): string[] {
  const origins = Array.from(
    new Set(
      entries
        .map((item) => item.trim().replace(/\/+$/, ''))
        .filter((item) => item.length > 0)
    )
  );
  if (origins.length === 0) {
    throw new Error('CORS_ORIGIN must include at least one non-empty origin.');
  }
  return origins;
}

export function parseCorsOrigin(raw: string | undefined): string | string[] {
  if (raw === undefined) {
    return 'http://localhost:5173';
  }
  const origins = normalizeCorsOriginEntries(raw.split(','));
  return origins.length === 1 ? origins[0]! : origins;
}

/**
 * Loads and validates runtime environment configuration for the API server.
 */
export function loadAppConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  loadRepoEnv();

  const jwtSecret = (overrides.jwtSecret ?? process.env.JWT_SECRET ?? '').trim();
  if (!jwtSecret) {
    throw new Error('JWT_SECRET must be configured and non-empty.');
  }

  const jwtIssuer = (overrides.jwtIssuer ?? process.env.JWT_ISSUER ?? 'seatcue-api').trim();
  const jwtAudience = (overrides.jwtAudience ?? process.env.JWT_AUDIENCE ?? 'seatcue-web').trim();
  if (!jwtIssuer || !jwtAudience) {
    throw new Error('JWT_ISSUER and JWT_AUDIENCE must be non-empty.');
  }

  const jwtExpiresInSeconds =
    overrides.jwtExpiresInSeconds ??
    parsePositiveInt(
      process.env.JWT_EXPIRES_IN_SECONDS,
      3600,
      'JWT_EXPIRES_IN_SECONDS'
    );

  const port =
    overrides.port ?? parsePositiveInt(process.env.PORT, 4000, 'PORT');

  const host = parseHost(
    overrides.host !== undefined ? overrides.host : process.env.HOST
  );

  const trustProxy =
    overrides.trustProxy !== undefined
      ? overrides.trustProxy
      : parseTrustProxy(process.env.TRUST_PROXY);

  const corsOrigin =
    overrides.corsOrigin !== undefined
      ? Array.isArray(overrides.corsOrigin)
        ? normalizeCorsOriginEntries(overrides.corsOrigin)
        : parseCorsOrigin(overrides.corsOrigin)
      : parseCorsOrigin(process.env.CORS_ORIGIN);

  const registerRateLimitWindowMs =
    overrides.registerRateLimitWindowMs ??
    parsePositiveInt(
      process.env.RATE_LIMIT_REGISTER_WINDOW_MS,
      15 * 60 * 1000,
      'RATE_LIMIT_REGISTER_WINDOW_MS'
    );
  const registerRateLimitMax =
    overrides.registerRateLimitMax ??
    parsePositiveInt(
      process.env.RATE_LIMIT_REGISTER_MAX,
      50,
      'RATE_LIMIT_REGISTER_MAX'
    );

  const loginRateLimitWindowMs =
    overrides.loginRateLimitWindowMs ??
    parsePositiveInt(
      process.env.RATE_LIMIT_LOGIN_WINDOW_MS,
      15 * 60 * 1000,
      'RATE_LIMIT_LOGIN_WINDOW_MS'
    );
  const loginRateLimitMax =
    overrides.loginRateLimitMax ??
    parsePositiveInt(
      process.env.RATE_LIMIT_LOGIN_MAX,
      50,
      'RATE_LIMIT_LOGIN_MAX'
    );

  const razorpayKeyId = parseOptionalSecretOrId(
    overrides.razorpayKeyId !== undefined
      ? overrides.razorpayKeyId
      : process.env.RAZORPAY_KEY_ID
  );
  const razorpayKeySecret = parseOptionalSecretOrId(
    overrides.razorpayKeySecret !== undefined
      ? overrides.razorpayKeySecret
      : process.env.RAZORPAY_KEY_SECRET
  );

  return {
    jwtSecret,
    jwtIssuer,
    jwtAudience,
    jwtExpiresInSeconds,
    port,
    host,
    trustProxy,
    corsOrigin,
    registerRateLimitWindowMs,
    registerRateLimitMax,
    loginRateLimitWindowMs,
    loginRateLimitMax,
    reservationOnly: process.env.NODE_ENV !== 'production' &&
      (overrides.reservationOnly ?? process.env.RESERVATION_ONLY === 'true'),
    razorpayKeyId,
    razorpayKeySecret
  };
}
