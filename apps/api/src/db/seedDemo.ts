import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import type { EventCategory } from '../domain/validation.js';
import { createPool, loadRepoEnv, resolveDatabaseUrl, withTransaction } from './pool.js';

export interface DemoEventTemplate {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  offsetDays: number;
  ticketPriceMinor: number;
  capacity: number;
}

export interface SeedDemoOptions {
  now?: Date;
  nodeEnv?: string;
}

export interface SeedDemoResult {
  inserted: number;
  skipped: number;
  codes: string[];
}

export const DEMO_EVENT_TEMPLATES: readonly DemoEventTemplate[] = [
  {
    code: 'DEMO-MQ-01',
    name: 'Midnight Quartet',
    venue: 'Harbour Hall',
    category: 'concert',
    offsetDays: 1,
    ticketPriceMinor: 75000,
    capacity: 3
  },
  {
    code: 'DEMO-CONF-01',
    name: 'Systems Craft Summit',
    venue: 'Civic Auditorium',
    category: 'conference',
    offsetDays: 3,
    ticketPriceMinor: 250000,
    capacity: 120
  },
  {
    code: 'DEMO-SPRT-01',
    name: 'Harbour City Derby',
    venue: 'Bayfront Stadium',
    category: 'sports',
    offsetDays: 5,
    ticketPriceMinor: 120000,
    capacity: 80
  },
  {
    code: 'DEMO-THTR-01',
    name: 'The Glass Lantern',
    venue: 'Royal Playhouse',
    category: 'theatre',
    offsetDays: 7,
    ticketPriceMinor: 95000,
    capacity: 45
  },
  {
    code: 'DEMO-FREE-01',
    name: 'Courtyard Vinyl Fair',
    venue: 'Dockside Pavilion',
    category: 'other',
    offsetDays: 10,
    ticketPriceMinor: 0,
    capacity: 60
  },
  {
    code: 'DEMO-SOLD-01',
    name: 'Monsoon Jazz Finale',
    venue: 'Glasshouse Stage',
    category: 'concert',
    offsetDays: 12,
    ticketPriceMinor: 180000,
    capacity: 0
  }
];

function assertDemoSeedAllowed(nodeEnv: string | undefined): void {
  if (nodeEnv?.trim().toLowerCase() === 'production') {
    throw new Error('Demo catalogue seed is disabled in production.');
  }
}

function buildFutureStartAt(baseNow: Date, offsetDays: number): Date {
  const startsAt = new Date(baseNow.getTime() + offsetDays * 86_400_000);
  startsAt.setUTCSeconds(0, 0);
  if (startsAt.getTime() <= baseNow.getTime()) {
    startsAt.setUTCMinutes(startsAt.getUTCMinutes() + 1);
  }
  return startsAt;
}

/**
 * Idempotently inserts upcoming showcase events into `events` using
 * `ON CONFLICT (code) DO NOTHING`, without seeding any user accounts.
 */
export async function seedDemoEvents(
  pool: Pool,
  options: SeedDemoOptions = {}
): Promise<SeedDemoResult> {
  assertDemoSeedAllowed(options.nodeEnv ?? process.env.NODE_ENV);
  const baseNow = options.now ?? new Date();

  return withTransaction(pool, async (client) => {
    const insertedCodes: string[] = [];
    let skipped = 0;

    for (const template of DEMO_EVENT_TEMPLATES) {
      const startsAt = buildFutureStartAt(baseNow, template.offsetDays);
      const res = await client.query<{ code: string }>(
        `INSERT INTO events (
           code,
           name,
           venue,
           category,
           starts_at,
           ticket_price_minor,
           capacity,
           seats_available
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
         ON CONFLICT (code) DO NOTHING
         RETURNING code`,
        [
          template.code,
          template.name,
          template.venue,
          template.category,
          startsAt,
          template.ticketPriceMinor,
          template.capacity
        ]
      );

      const insertedRow = res.rows[0];
      if (insertedRow) {
        insertedCodes.push(insertedRow.code);
      } else {
        skipped += 1;
      }
    }

    return {
      inserted: insertedCodes.length,
      skipped,
      codes: insertedCodes
    };
  });
}

/**
 * CLI runner targeting `DATABASE_URL` (`resolveDatabaseUrl('dev')` only).
 */
export async function runDemoSeedCli(
  argv: readonly string[] = process.argv.slice(2)
): Promise<SeedDemoResult> {
  loadRepoEnv();

  if (argv.includes('--test')) {
    throw new Error('Demo seed only targets the development database (DATABASE_URL), not --test.');
  }

  assertDemoSeedAllowed(process.env.NODE_ENV);

  const connectionString = resolveDatabaseUrl('dev');
  const pool = createPool(connectionString);
  try {
    return await seedDemoEvents(pool);
  } finally {
    await pool.end();
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1]!)).href === import.meta.url;

if (isMain) {
  const args = process.argv.slice(2);
  const modeLabel = args.includes('--ci') ? 'ci' : 'dev';
  runDemoSeedCli(args)
    .then((result) => {
      console.log(
        `Seeded demo catalogue (${modeLabel}): inserted=${result.inserted}, skipped=${result.skipped}, codes=[${result.codes.join(', ')}]`
      );
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Demo seed failed: ${message}`);
      process.exit(1);
    });
}
