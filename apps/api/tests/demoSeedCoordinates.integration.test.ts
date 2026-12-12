import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { resolveDatabaseUrl } from '../src/db/pool.js';
import { seedDemoEvents } from '../src/db/seedDemo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

describe('Demo catalogue coordinates and null-coordinate backfill', () => {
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

  it('seeds all 6 demo events with real Indian venue coordinates and locationLabel', async () => {
    const baseNow = new Date('2026-12-11T12:00:00.000Z');
    const result = await seedDemoEvents(pool, { now: baseNow, nodeEnv: 'development' });

    expect(result.inserted).toBe(6);
    expect(result.skipped).toBe(0);

    const rows = await pool.query<{
      code: string;
      latitude: number | null;
      longitude: number | null;
      location_label: string | null;
    }>('SELECT code, latitude, longitude, location_label FROM events ORDER BY code ASC');

    expect(rows.rows).toEqual([
      {
        code: 'DEMO-CONF-01',
        latitude: 12.9716,
        longitude: 77.5946,
        location_label: 'MG Road, Bengaluru'
      },
      {
        code: 'DEMO-FREE-01',
        latitude: 13.0545,
        longitude: 80.2584,
        location_label: 'Alwarpet, Chennai'
      },
      {
        code: 'DEMO-MQ-01',
        latitude: 18.922,
        longitude: 72.8347,
        location_label: 'Colaba Waterfront, Mumbai'
      },
      {
        code: 'DEMO-SOLD-01',
        latitude: 22.5448,
        longitude: 88.3426,
        location_label: 'Maidan, Kolkata'
      },
      {
        code: 'DEMO-SPRT-01',
        latitude: 28.6129,
        longitude: 77.2295,
        location_label: 'India Gate Precinct, New Delhi'
      },
      {
        code: 'DEMO-THTR-01',
        latitude: 15.4989,
        longitude: 73.8165,
        location_label: 'Campal, Panaji, Goa'
      }
    ]);
  });

  it('backfills null coordinates on pre-existing DEMO-* rows while preserving edits and accurate inserted/skipped counts', async () => {
    const baseNow = new Date('2026-12-11T12:00:00.000Z');

    // Simulate pre-migration rows already existing without coordinates
    await pool.query(
      `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available)
       VALUES
         ('DEMO-MQ-01', 'Midnight Quartet (Pre-existing)', 'Harbour Hall', 'concert', '2026-12-12T12:00:00Z', 75000, 3, 3),
         ('DEMO-CONF-01', 'Systems Craft Summit', 'Civic Auditorium', 'conference', '2026-12-14T12:00:00Z', 250000, 120, 120),
         ('DEMO-SPRT-01', 'Harbour City Derby', 'Bayfront Stadium', 'sports', '2026-12-16T12:00:00Z', 120000, 80, 80),
         ('DEMO-THTR-01', 'The Glass Lantern', 'Royal Playhouse', 'theatre', '2026-12-18T12:00:00Z', 95000, 45, 45),
         ('DEMO-FREE-01', 'Courtyard Vinyl Fair', 'Dockside Pavilion', 'other', '2026-12-21T12:00:00Z', 0, 60, 60),
         ('DEMO-SOLD-01', 'Monsoon Jazz Finale', 'Glasshouse Stage', 'concert', '2026-12-23T12:00:00Z', 180000, 0, 0)`
    );

    const backfillRun = await seedDemoEvents(pool, { now: baseNow, nodeEnv: 'development' });
    expect(backfillRun.inserted).toBe(0);
    expect(backfillRun.skipped).toBe(6);
    expect(backfillRun.codes).toEqual([]);

    const mqRow = await pool.query<{
      name: string;
      latitude: number | null;
      longitude: number | null;
      location_label: string | null;
    }>('SELECT name, latitude, longitude, location_label FROM events WHERE code = $1', ['DEMO-MQ-01']);

    expect(mqRow.rows[0]).toEqual({
      name: 'Midnight Quartet (Pre-existing)',
      latitude: 18.922,
      longitude: 72.8347,
      location_label: 'Colaba Waterfront, Mumbai'
    });

    // Customize coordinates and ensure subsequent run preserves custom non-null coordinates
    await pool.query(
      `UPDATE events SET latitude = 19.0, longitude = 73.0, location_label = 'Custom Mumbai' WHERE code = 'DEMO-MQ-01'`
    );
    const repeatRun = await seedDemoEvents(pool, { now: baseNow, nodeEnv: 'development' });
    expect(repeatRun.inserted).toBe(0);
    expect(repeatRun.skipped).toBe(6);
    expect(repeatRun.codes).toEqual([]);

    const afterRepeat = await pool.query<{
      latitude: number | null;
      longitude: number | null;
      location_label: string | null;
    }>('SELECT latitude, longitude, location_label FROM events WHERE code = $1', ['DEMO-MQ-01']);
    expect(afterRepeat.rows[0]).toEqual({
      latitude: 19,
      longitude: 73,
      location_label: 'Custom Mumbai'
    });
  });
});
