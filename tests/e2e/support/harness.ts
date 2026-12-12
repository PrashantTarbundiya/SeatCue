import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import argon2 from 'argon2';
import dotenv from 'dotenv';
import { Client, Pool } from 'pg';
import { expect, type Page } from '@playwright/test';

export const REPO_ROOT = path.resolve(__dirname, '../../..');
export const API_URL = process.env.E2E_API_URL ?? 'http://localhost:4000/api';
export const API_HEALTH_URL = API_URL.replace(/\/api\/?$/, '/health');

dotenv.config({ path: path.join(REPO_ROOT, '.env') });

function normalizeDbIdentity(connectionString: string): string {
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

export function getTestDatabaseUrl(): string {
  const devUrl = process.env.DATABASE_URL?.trim() ?? '';
  const testUrl = process.env.TEST_DATABASE_URL?.trim() ?? '';
  if (!testUrl) {
    throw new Error('TEST_DATABASE_URL must be configured for E2E tests.');
  }
  if (devUrl && (devUrl === testUrl || normalizeDbIdentity(devUrl) === normalizeDbIdentity(testUrl))) {
    throw new Error('TEST_DATABASE_URL must not alias DATABASE_URL.');
  }
  return testUrl;
}

export function getJwtConfigFromEnv() {
  return {
    jwtSecret: process.env.JWT_SECRET?.trim() || 'e2e-test-jwt-secret-at-least-32-chars-long',
    jwtIssuer: process.env.JWT_ISSUER?.trim() || 'seatcue-api',
    jwtAudience: process.env.JWT_AUDIENCE?.trim() || 'seatcue-web',
    jwtExpiresInSeconds: process.env.JWT_EXPIRES_IN_SECONDS?.trim() || '3600',
    adminEmail: (process.env.ADMIN_EMAIL?.trim() || 'admin@seatcue.local').toLowerCase(),
    adminPassword: process.env.ADMIN_PASSWORD?.trim() || 'AdminSeatCue!2026'
  };
}

export async function ensureTestMigrationsAndPool(): Promise<Pool> {
  const testDbUrl = getTestDatabaseUrl();
  const client = new Client({ connectionString: testDbUrl });
  await client.connect();
  try {
    const check = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name IN ('users', 'events', 'bookings')`
    );
    if (check.rows[0]?.count !== '3') {
      throw new Error(
        'TEST_DATABASE_URL is missing migrated tables (users, events, bookings). Run `npm run db:migrate:test` first.'
      );
    }
  } finally {
    await client.end();
  }

  return new Pool({ connectionString: testDbUrl });
}

export async function resetAndSeedTestDb(pool: Pool): Promise<{
  adminEmail: string;
  adminPassword: string;
}> {
  const { adminEmail, adminPassword } = getJwtConfigFromEnv();
  await pool.query('TRUNCATE TABLE bookings, events, users RESTART IDENTITY CASCADE');

  const hash = await argon2.hash(adminPassword, { type: argon2.argon2id });
  await pool.query(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, $2, 'admin')`,
    [adminEmail, hash]
  );

  return { adminEmail, adminPassword };
}

export class ApiServerController {
  private proc: ChildProcess | null = null;
  private logs: string[] = [];

  getLogs(): string {
    return this.logs.join('');
  }

  clearLogs(): void {
    this.logs = [];
  }

  async start(): Promise<void> {
    if (this.proc) {
      throw new Error('API server is already running.');
    }

    const testDbUrl = getTestDatabaseUrl();
    const jwt = getJwtConfigFromEnv();
    const srcEntry = path.join(REPO_ROOT, 'apps', 'api', 'src', 'index.ts');
    const tsxCli = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');

    // A previous build can be stale. Exercise the source in the current checkout.
    const args = [tsxCli, srcEntry];

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: testDbUrl,
      RESERVATION_ONLY: 'true',
      RAZORPAY_KEY_ID: '',
      RAZORPAY_KEY_SECRET: '',
      // Explicitly blank TEST_DATABASE_URL so resolveDatabaseUrl('dev') targets testDbUrl cleanly.
      TEST_DATABASE_URL: '',
      JWT_SECRET: jwt.jwtSecret,
      JWT_ISSUER: jwt.jwtIssuer,
      JWT_AUDIENCE: jwt.jwtAudience,
      JWT_EXPIRES_IN_SECONDS: jwt.jwtExpiresInSeconds,
      PORT: new URL(API_URL).port || '80',
      CORS_ORIGIN: new URL(process.env.E2E_BASE_URL ?? 'http://localhost:5173').origin,
      RATE_LIMIT_REGISTER_MAX: '500',
      RATE_LIMIT_LOGIN_MAX: '500'
    };

    this.proc = spawn(process.execPath, args, {
      cwd: path.join(REPO_ROOT, 'apps', 'api'),
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    this.proc.stdout?.on('data', (chunk: Buffer) => {
      this.logs.push(chunk.toString('utf8'));
    });
    this.proc.stderr?.on('data', (chunk: Buffer) => {
      this.logs.push(chunk.toString('utf8'));
    });

    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if (this.proc.exitCode !== null) {
        throw new Error(`API server exited early (${this.proc.exitCode}):\n${this.getLogs()}`);
      }
      try {
        const res = await fetch(API_HEALTH_URL);
        if (res.ok) {
          const body = (await res.json()) as { ok?: boolean };
          if (body.ok === true) {
            return;
          }
        }
      } catch {
        // Server still binding.
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    throw new Error(`Timed out waiting for API health endpoint. Logs:\n${this.getLogs()}`);
  }

  async stop(): Promise<void> {
    if (!this.proc) {
      return;
    }

    const child = this.proc;
    this.proc = null;

    if (child.exitCode !== null) {
      return;
    }

    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore already exited.
        }
        resolve();
      }, 5000);

      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });

      child.kill('SIGTERM');
    });
  }

  async restart(): Promise<void> {
    await this.stop();
    await this.start();
  }
}

export function attachBrowserErrorListeners(page: Page): {
  consoleErrors: string[];
  reactErrors: string[];
  pageErrors: string[];
} {
  const consoleErrors: string[] = [];
  const reactErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      consoleErrors.push(text);
      if (!text.startsWith('Failed to load resource:')) {
        reactErrors.push(text);
      }
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  return { consoleErrors, reactErrors, pageErrors };
}

export async function saveEvidenceScreenshot(page: Page, filename: string): Promise<void> {
  const dir = process.env.E2E_SCREENSHOT_DIR?.trim();
  if (!dir) {
    return;
  }
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, filename), fullPage: true });
}

export async function assertNoHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollWidth: doc.scrollWidth,
      innerWidth: window.innerWidth
    };
  });
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected on ${contextLabel}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

export async function registerViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/register');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel('Email address')).toHaveValue(email.trim().toLowerCase());
}

export async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  if (page.url().startsWith('http')) {
    await page.evaluate(() => {
      window.history.replaceState(null, '', window.location.href);
    });
  }
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/events/);
}

export async function signOutViaUi(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
}

export function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function toLocalDateInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
