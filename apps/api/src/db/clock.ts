import type { Pool, PoolClient } from 'pg';

export type ClockFn = () => Date | Promise<Date>;
type Queryable = Pool | PoolClient;

/**
 * Samples PostgreSQL `clock_timestamp()` (or an injected test clock) after
 * locks are held so wait time across a boundary is never masked by transaction start time.
 */
export async function sampleDbClock(db: Queryable, clock?: ClockFn): Promise<Date> {
  if (clock) {
    return new Date((await clock()).getTime());
  }
  const result = await db.query<{ now: Date }>('SELECT clock_timestamp() AS now');
  const row = result.rows[0];
  if (!row) {
    throw new Error('Failed to sample database clock_timestamp().');
  }
  return row.now;
}
