import type { Pool, PoolClient } from 'pg';
import { AppError } from '../domain/errors.js';
import type {
  CreateEventInput,
  EventCategory,
  EventSearchFilters,
  UpdateEventInput
} from '../domain/validation.js';

export interface EventDto {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  ticketPriceMinor: number;
  capacity: number;
  seatsAvailable: number;
}

export interface LockedEventRecord {
  dto: EventDto;
  startsAtDate: Date;
}

type Queryable = Pool | PoolClient;

interface EventDbRow {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  starts_at: Date;
  ticket_price_minor: string | number;
  capacity: number;
  seats_available: number;
}

const EVENT_SELECT_COLUMNS = `
  id,
  code,
  name,
  venue,
  category,
  starts_at,
  ticket_price_minor,
  capacity,
  seats_available
`;

function parseMinorNumber(value: string | number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(num)) {
    throw new Error(`Monetary value ${String(value)} exceeds safe integer range.`);
  }
  return num;
}

function mapEventRow(row: EventDbRow): LockedEventRecord {
  const startsAtDate = new Date(row.starts_at.getTime());
  return {
    startsAtDate,
    dto: {
      id: row.id,
      code: row.code,
      name: row.name,
      venue: row.venue,
      category: row.category,
      startsAt: startsAtDate.toISOString(),
      ticketPriceMinor: parseMinorNumber(row.ticket_price_minor),
      capacity: row.capacity,
      seatsAvailable: row.seats_available
    }
  };
}

function isPgErrorCode(error: unknown, code: string, constraint?: string): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const pgError = error as { code?: unknown; constraint?: unknown };
  if (pgError.code !== code) {
    return false;
  }
  return constraint === undefined || pgError.constraint === constraint;
}

export async function insertEvent(
  db: Queryable,
  input: CreateEventInput
): Promise<EventDto> {
  try {
    const result = await db.query<EventDbRow>(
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
       RETURNING ${EVENT_SELECT_COLUMNS}`,
      [
        input.code,
        input.name,
        input.venue,
        input.category,
        input.startsAt,
        input.ticketPriceMinor,
        input.capacity
      ]
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error('Event insertion returned no row.');
    }
    return mapEventRow(row).dto;
  } catch (error) {
    if (isPgErrorCode(error, '23505', 'events_code_unique')) {
      throw new AppError(409, 'EVENT_CODE_EXISTS', 'An event with this code already exists.');
    }
    throw error;
  }
}

export async function findEventByIdForUpdate(
  client: PoolClient,
  eventId: string
): Promise<LockedEventRecord | null> {
  const result = await client.query<EventDbRow>(
    `SELECT ${EVENT_SELECT_COLUMNS}
     FROM events
     WHERE id = $1
     FOR UPDATE`,
    [eventId]
  );
  const row = result.rows[0];
  return row ? mapEventRow(row) : null;
}

export async function hasAnyEventBookings(
  db: Queryable,
  eventId: string
): Promise<boolean> {
  const result = await db.query<{ has_bookings: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM bookings WHERE event_id = $1
     ) AS has_bookings`,
    [eventId]
  );
  return Boolean(result.rows[0]?.has_bookings);
}

export async function updateEvent(
  client: PoolClient,
  eventId: string,
  input: UpdateEventInput
): Promise<EventDto> {
  try {
    const result = await client.query<EventDbRow>(
      `UPDATE events
       SET code = $2,
           name = $3,
           venue = $4,
           category = $5,
           starts_at = $6,
           ticket_price_minor = $7
       WHERE id = $1
       RETURNING ${EVENT_SELECT_COLUMNS}`,
      [
        eventId,
        input.code,
        input.name,
        input.venue,
        input.category,
        input.startsAt,
        input.ticketPriceMinor
      ]
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');
    }
    return mapEventRow(row).dto;
  } catch (error) {
    if (isPgErrorCode(error, '23505', 'events_code_unique')) {
      throw new AppError(409, 'EVENT_CODE_EXISTS', 'An event with this code already exists.');
    }
    throw error;
  }
}

export async function deleteUnusedEvent(
  client: PoolClient,
  eventId: string
): Promise<boolean> {
  try {
    const result = await client.query('DELETE FROM events WHERE id = $1', [eventId]);
    return (result.rowCount ?? 0) > 0;
  } catch (error) {
    if (isPgErrorCode(error, '23503')) {
      throw new AppError(
        409,
        'EVENT_HAS_BOOKINGS',
        'Events with booking history cannot be deleted.'
      );
    }
    throw error;
  }
}

export async function addEventSeats(
  client: PoolClient,
  eventId: string,
  seats: number
): Promise<EventDto> {
  const result = await client.query<EventDbRow>(
    `UPDATE events
     SET capacity = capacity + $2,
         seats_available = seats_available + $2
     WHERE id = $1
     RETURNING ${EVENT_SELECT_COLUMNS}`,
    [eventId, seats]
  );
  const row = result.rows[0];
  if (!row) {
    throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');
  }
  return mapEventRow(row).dto;
}

/**
 * Lists or searches upcoming events (`starts_at > sampledNow`) using literal
 * case-insensitive substring matching, exact category equality, inclusive price bounds,
 * half-open `[startsFrom, startsBefore)` time bounds, and deterministic `(starts_at, id)` sorting.
 */
export async function searchUpcomingEvents(
  db: Queryable,
  sampledNow: Date,
  filters: EventSearchFilters = {}
): Promise<EventDto[]> {
  const conditions: string[] = ['starts_at > $1'];
  const params: unknown[] = [sampledNow];

  const pushCondition = (buildSql: (paramIndex: number) => string, value: unknown) => {
    params.push(value);
    conditions.push(buildSql(params.length));
  };

  if (filters.name !== undefined) {
    pushCondition((idx) => `strpos(lower(name), lower($${idx})) > 0`, filters.name);
  }
  if (filters.venue !== undefined) {
    pushCondition((idx) => `strpos(lower(venue), lower($${idx})) > 0`, filters.venue);
  }
  if (filters.category !== undefined) {
    pushCondition((idx) => `lower(category) = lower($${idx})`, filters.category);
  }
  if (filters.startsFrom !== undefined) {
    pushCondition((idx) => `starts_at >= $${idx}`, filters.startsFrom);
  }
  if (filters.startsBefore !== undefined) {
    pushCondition((idx) => `starts_at < $${idx}`, filters.startsBefore);
  }
  if (filters.minPriceMinor !== undefined) {
    pushCondition((idx) => `ticket_price_minor >= $${idx}`, filters.minPriceMinor);
  }
  if (filters.maxPriceMinor !== undefined) {
    pushCondition((idx) => `ticket_price_minor <= $${idx}`, filters.maxPriceMinor);
  }

  const result = await db.query<EventDbRow>(
    `SELECT ${EVENT_SELECT_COLUMNS}
     FROM events
     WHERE ${conditions.join(' AND ')}
     ORDER BY starts_at ASC, id ASC`,
    params
  );

  return result.rows.map((row) => mapEventRow(row).dto);
}
