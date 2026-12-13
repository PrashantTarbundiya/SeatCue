import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { assertDistinctDatabaseUrls } from '../src/db/pool.js';
import { seedAdmin } from '../src/db/seedAdmin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const testDbUrl = process.env.TEST_DATABASE_URL;
const devDbUrl = process.env.DATABASE_URL;

describe('M0 PostgreSQL migrations and admin seed (P02)', () => {
  let client: Client;

  beforeAll(async () => {
    const validated = assertDistinctDatabaseUrls(devDbUrl, testDbUrl);
    client = new Client({ connectionString: validated.testDatabaseUrl });
    await client.connect();
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  });

  afterAll(async () => {
    if (client) {
      await client.end();
    }
  });

  it('rejects missing or aliased TEST_DATABASE_URL and DATABASE_URL', () => {
    expect(() =>
      assertDistinctDatabaseUrls(
        'postgresql://seatcue:seatcue@localhost:5432/seatcue_dev',
        'postgresql://seatcue:seatcue@localhost:5432/seatcue_dev'
      )
    ).toThrow(/TEST_DATABASE_URL/i);

    expect(() =>
      assertDistinctDatabaseUrls(
        'postgresql://seatcue:seatcue@localhost:5432/seatcue_dev',
        'postgresql://seatcue:seatcue@127.0.0.1:5432/seatcue_dev'
      )
    ).toThrow(/TEST_DATABASE_URL/i);

    expect(() =>
      assertDistinctDatabaseUrls(
        'postgresql://seatcue:seatcue@localhost:5432/seatcue_dev',
        undefined
      )
    ).toThrow(/TEST_DATABASE_URL/i);

    expect(() =>
      assertDistinctDatabaseUrls(
        'postgresql://seatcue:seatcue@localhost:5432/seatcue_dev',
        'postgresql://seatcue:seatcue@localhost:5432/seatcue_test'
      )
    ).not.toThrow();
  });

  it('migrates an empty test database with required tables, columns, constraints, FKs and indexes', async () => {
    const firstRun = await runMigrations({ target: 'test' });
    expect(firstRun.applied).toContain('001_init.sql');
    expect(firstRun.applied).toContain('002_event_coordinates.sql');

    const secondRun = await runMigrations({ target: 'test' });
    expect(secondRun.applied).toEqual([]);
    expect(secondRun.skipped).toContain('001_init.sql');
    expect(secondRun.skipped).toContain('002_event_coordinates.sql');

    const tablesResult = await client.query<{ tablename: string }>(
      `SELECT tablename
       FROM pg_tables
       WHERE schemaname = 'public'
         AND tablename IN ('users', 'events', 'bookings')
       ORDER BY tablename`
    );
    expect(tablesResult.rows.map((r) => r.tablename)).toEqual([
      'bookings',
      'events',
      'users'
    ]);

    const columnsResult = await client.query<{
      table_name: string;
      column_name: string;
      is_nullable: string;
    }>(
      `SELECT table_name, column_name, is_nullable
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name IN ('users', 'events', 'bookings')
       ORDER BY table_name, ordinal_position`
    );

    const columnsByTable = new Map<string, Map<string, string>>();
    for (const row of columnsResult.rows) {
      if (!columnsByTable.has(row.table_name)) {
        columnsByTable.set(row.table_name, new Map());
      }
      columnsByTable.get(row.table_name)!.set(row.column_name, row.is_nullable);
    }

    expect(Array.from(columnsByTable.get('users')?.entries() ?? [])).toEqual([
      ['id', 'NO'],
      ['email', 'NO'],
      ['password_hash', 'NO'],
      ['role', 'NO']
    ]);

    expect(Array.from(columnsByTable.get('events')?.entries() ?? [])).toEqual([
      ['id', 'NO'],
      ['code', 'NO'],
      ['name', 'NO'],
      ['venue', 'NO'],
      ['category', 'NO'],
      ['starts_at', 'NO'],
      ['ticket_price_minor', 'NO'],
      ['capacity', 'NO'],
      ['seats_available', 'NO'],
      ['latitude', 'YES'],
      ['longitude', 'YES'],
      ['location_label', 'YES']
    ]);

    expect(Array.from(columnsByTable.get('bookings')?.entries() ?? [])).toEqual([
      ['id', 'NO'],
      ['user_id', 'NO'],
      ['event_id', 'NO'],
      ['tickets', 'NO'],
      ['unit_price_minor', 'NO'],
      ['total_price_minor', 'NO'],
      ['booked_at', 'NO'],
      ['status', 'NO'],
      ['cancelled_at', 'YES']
    ]);

    const uniqueResult = await client.query<{
      conname: string;
      table_name: string;
    }>(
      `SELECT c.conname, t.relname AS table_name
       FROM pg_constraint c
       JOIN pg_class t ON t.oid = c.conrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
       WHERE n.nspname = 'public'
         AND c.contype = 'u'`
    );
    expect(uniqueResult.rows).toEqual(
      expect.arrayContaining([
        { conname: 'users_email_unique', table_name: 'users' },
        { conname: 'events_code_unique', table_name: 'events' }
      ])
    );

    const fkResult = await client.query<{
      table_name: string;
      ref_table: string;
      confdeltype: string;
    }>(
      `SELECT t.relname AS table_name, rt.relname AS ref_table, c.confdeltype::text AS confdeltype
       FROM pg_constraint c
       JOIN pg_class t ON t.oid = c.conrelid
       JOIN pg_class rt ON rt.oid = c.confrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
       WHERE n.nspname = 'public'
         AND c.contype = 'f'`
    );
    expect(fkResult.rows).toEqual(
      expect.arrayContaining([
        { table_name: 'bookings', ref_table: 'users', confdeltype: 'r' },
        { table_name: 'bookings', ref_table: 'events', confdeltype: 'r' }
      ])
    );

    const indexResult = await client.query<{
      tablename: string;
      indexdef: string;
    }>(
      `SELECT tablename, indexdef
       FROM pg_indexes
       WHERE schemaname = 'public'`
    );
    const defs = indexResult.rows.map((r) => `${r.tablename}:${r.indexdef}`);
    expect(defs.some((d) => d.startsWith('events:') && /\(starts_at,\s*id\)/i.test(d))).toBe(true);
    expect(
      defs.some(
        (d) =>
          d.startsWith('bookings:') &&
          /\(user_id,\s*booked_at DESC,\s*id DESC\)/i.test(d)
      )
    ).toBe(true);
    expect(defs.some((d) => d.startsWith('bookings:') && /\(event_id\)/i.test(d))).toBe(true);
  });

  it('enforces table checks, unique constraint names, and ON DELETE RESTRICT at runtime', async () => {
    const userRes = await client.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role)
       VALUES ('asha@seatcue.local', '$argon2id$v=19$m=65536,t=3,p=4$dummy$dummy', 'user')
       RETURNING id`
    );
    const userId = userRes.rows[0]!.id;

    await expect(
      client.query(
        `INSERT INTO users (email, password_hash, role)
         VALUES ('asha@seatcue.local', 'hash2', 'user')`
      )
    ).rejects.toMatchObject({ code: '23505', constraint: 'users_email_unique' });

    await expect(
      client.query(
        `INSERT INTO users (email, password_hash, role)
         VALUES ('badrole@seatcue.local', 'hash', 'superadmin')`
      )
    ).rejects.toMatchObject({ code: '23514' });

    const eventRes = await client.query<{ id: string }>(
      `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available)
       VALUES ('MQ-001', 'Midnight Quartet', 'Harbour Hall', 'concert', now() + interval '1 day', 75000, 3, 3)
       RETURNING id`
    );
    const eventId = eventRes.rows[0]!.id;

    await expect(
      client.query(
        `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available)
         VALUES ('MQ-001', 'Dup', 'Hall', 'concert', now() + interval '1 day', 100, 1, 1)`
      )
    ).rejects.toMatchObject({ code: '23505', constraint: 'events_code_unique' });

    await expect(
      client.query(
        `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available)
         VALUES ('BAD-PRICE', 'Bad Price', 'Hall', 'concert', now() + interval '1 day', -1, 1, 1)`
      )
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      client.query(
        `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available)
         VALUES ('BAD-SEATS', 'Bad Seats', 'Hall', 'concert', now() + interval '1 day', 0, 2, 3)`
      )
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      client.query(
        `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available, latitude)
         VALUES ('BAD-LAT-ONLY', 'Bad Lat Only', 'Hall', 'concert', now() + interval '1 day', 0, 2, 2, 18.922)`
      )
    ).rejects.toMatchObject({ code: '23514', constraint: 'events_coordinates_pair_check' });

    await expect(
      client.query(
        `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available, longitude)
         VALUES ('BAD-LNG-ONLY', 'Bad Lng Only', 'Hall', 'concert', now() + interval '1 day', 0, 2, 2, 72.8347)`
      )
    ).rejects.toMatchObject({ code: '23514', constraint: 'events_coordinates_pair_check' });

    await expect(
      client.query(
        `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available, latitude, longitude)
         VALUES ('BAD-LAT-RANGE', 'Bad Lat Range', 'Hall', 'concert', now() + interval '1 day', 0, 2, 2, 90.001, 72.8347)`
      )
    ).rejects.toMatchObject({ code: '23514', constraint: 'events_coordinates_pair_check' });

    await expect(
      client.query(
        `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available, latitude, longitude)
         VALUES ('BAD-LNG-RANGE', 'Bad Lng Range', 'Hall', 'concert', now() + interval '1 day', 0, 2, 2, 18.922, -180.001)`
      )
    ).rejects.toMatchObject({ code: '23514', constraint: 'events_coordinates_pair_check' });

    await expect(
      client.query(
        `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available, location_label)
         VALUES ('BAD-LABEL', 'Blank Label', 'Hall', 'concert', now() + interval '1 day', 0, 2, 2, '   ')`
      )
    ).rejects.toMatchObject({ code: '23514', constraint: 'events_location_label_nonblank' });

    const pinnedRes = await client.query<{ id: string }>(
      `INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, capacity, seats_available, latitude, longitude, location_label)
       VALUES ('PINNED-1', 'Pinned Show', 'Hall', 'concert', now() + interval '1 day', 0, 2, 2, 18.9220, 72.8347, 'Colaba Waterfront, Mumbai')
       RETURNING id`
    );
    expect(pinnedRes.rows[0]?.id).toBeTruthy();

    await expect(
      client.query(
        `INSERT INTO bookings (user_id, event_id, tickets, unit_price_minor, total_price_minor, status, cancelled_at)
         VALUES ($1, $2, 0, 75000, 0, 'confirmed', NULL)`,
        [userId, eventId]
      )
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      client.query(
        `INSERT INTO bookings (user_id, event_id, tickets, unit_price_minor, total_price_minor, status, cancelled_at)
         VALUES ($1, $2, 2, 75000, 999, 'confirmed', NULL)`,
        [userId, eventId]
      )
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      client.query(
        `INSERT INTO bookings (user_id, event_id, tickets, unit_price_minor, total_price_minor, status, cancelled_at)
         VALUES ($1, $2, 2, 75000, 150000, 'confirmed', clock_timestamp())`,
        [userId, eventId]
      )
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      client.query(
        `INSERT INTO bookings (user_id, event_id, tickets, unit_price_minor, total_price_minor, status, cancelled_at)
         VALUES ($1, $2, 2, 75000, 150000, 'cancelled', NULL)`,
        [userId, eventId]
      )
    ).rejects.toMatchObject({ code: '23514' });

    await client.query(
      `INSERT INTO bookings (user_id, event_id, tickets, unit_price_minor, total_price_minor, status, cancelled_at)
       VALUES ($1, $2, 2, 75000, 150000, 'confirmed', NULL)`,
      [userId, eventId]
    );

    await expect(client.query(`DELETE FROM events WHERE id = $1`, [eventId])).rejects.toMatchObject({
      code: expect.stringMatching(/^(23503|23001)$/)
    });
    await expect(client.query(`DELETE FROM users WHERE id = $1`, [userId])).rejects.toMatchObject({
      code: expect.stringMatching(/^(23503|23001)$/)
    });
  });

  it('refuses missing ADMIN_EMAIL or ADMIN_PASSWORD and seeds Argon2id admin when provided', async () => {
    await expect(
      seedAdmin({
        connectionString: testDbUrl,
        email: '',
        password: 'ValidPassword123!'
      })
    ).rejects.toThrow(/ADMIN_EMAIL/i);

    await expect(
      seedAdmin({
        connectionString: testDbUrl,
        email: 'admin@seatcue.local',
        password: ''
      })
    ).rejects.toThrow(/ADMIN_PASSWORD/i);

    const seeded = await seedAdmin({
      connectionString: testDbUrl,
      email: ' Admin@SeatCue.local ',
      password: 'SeatCueTestAdmin!2026'
    });

    expect(seeded.email).toBe('admin@seatcue.local');
    expect(seeded.role).toBe('admin');

    const rowRes = await client.query<{ email: string; password_hash: string; role: string }>(
      `SELECT email, password_hash, role FROM users WHERE id = $1`,
      [seeded.id]
    );
    expect(rowRes.rows[0]?.email).toBe('admin@seatcue.local');
    expect(rowRes.rows[0]?.role).toBe('admin');
    expect(rowRes.rows[0]?.password_hash.startsWith('$argon2id$')).toBe(true);
    await expect(
      argon2.verify(rowRes.rows[0]!.password_hash, 'SeatCueTestAdmin!2026')
    ).resolves.toBe(true);
  });
});
