import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { resolveDatabaseUrl } from '../src/db/pool.js';
import { runDemoSeedCli, seedDemoEvents } from '../src/db/seedDemo.js';
import { EVENT_CATEGORIES } from '../src/domain/validation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

describe('Optional demo catalogue seed (seedDemo)', () => {
  let pool: Pool;

  beforeAll(async () => {
    const testDbUrl = resolveDatabaseUrl('test');
    await runMigrations({ target: 'test' });
    pool = new Pool({ connectionString: testDbUrl });
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE TABLE bookings, events, users RESTART IDENTITY CASCADE');
  });

  afterAll(async () => {
    await pool.end();
  });

  it('refuses production NODE_ENV and --test CLI target without writing rows', async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      await expect(seedDemoEvents(pool)).rejects.toThrow(/production/i);
    } finally {
      if (originalNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = originalNodeEnv;
      }
    }

    await expect(runDemoSeedCli(['--test'])).rejects.toThrow(/development|DATABASE_URL|test/i);

    const eventsCount = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM events');
    expect(eventsCount.rows[0]?.count).toBe('0');
  });

  it('seeds upcoming demo events idempotently across categories including Midnight Quartet and a sold-out showcase without creating users', async () => {
    const baseNow = new Date('2026-12-11T12:00:00.000Z');
    const first = await seedDemoEvents(pool, { now: baseNow, nodeEnv: 'development' });

    expect(first.inserted).toBeGreaterThanOrEqual(5);
    expect(first.skipped).toBe(0);
    expect(first.codes).toHaveLength(first.inserted);

    const eventsRes = await pool.query<{
      code: string;
      name: string;
      venue: string;
      category: string;
      starts_at: Date;
      ticket_price_minor: string;
      capacity: number;
      seats_available: number;
    }>(
      `SELECT code, name, venue, category, starts_at, ticket_price_minor::text, capacity, seats_available
       FROM events
       ORDER BY starts_at ASC, code ASC`
    );
    expect(eventsRes.rows).toHaveLength(first.inserted);

    const seededCategories = new Set(eventsRes.rows.map((row) => row.category));
    for (const category of EVENT_CATEGORIES) {
      expect(seededCategories.has(category)).toBe(true);
    }

    for (const row of eventsRes.rows) {
      expect(row.starts_at.getTime()).toBeGreaterThan(baseNow.getTime());
    }

    const midnightQuartet = eventsRes.rows.find(
      (row) => row.name === 'Midnight Quartet' && row.venue === 'Harbour Hall'
    );
    expect(midnightQuartet).toBeDefined();
    expect(Number(midnightQuartet?.ticket_price_minor)).toBe(75000);
    expect(midnightQuartet?.category).toBe('concert');

    const soldOutShowcase = eventsRes.rows.find((row) => row.seats_available === 0);
    expect(soldOutShowcase).toBeDefined();
    expect(soldOutShowcase?.capacity).toBe(0);

    // Must never seed hardcoded user/admin accounts
    const usersCount = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
    expect(usersCount.rows[0]?.count).toBe('0');

    // Modify one event and verify re-running seedDemoEvents skips all existing codes (ON CONFLICT DO NOTHING)
    await pool.query(`UPDATE events SET name = 'Midnight Quartet (Edited)' WHERE code = $1`, [
      midnightQuartet!.code
    ]);

    const second = await seedDemoEvents(pool, { now: baseNow, nodeEnv: 'development' });
    expect(second.inserted).toBe(0);
    expect(second.skipped).toBe(first.inserted);
    expect(second.codes).toEqual([]);

    const afterSecondRes = await pool.query<{ name: string }>(
      'SELECT name FROM events WHERE code = $1',
      [midnightQuartet!.code]
    );
    expect(afterSecondRes.rows[0]?.name).toBe('Midnight Quartet (Edited)');
  });
});
