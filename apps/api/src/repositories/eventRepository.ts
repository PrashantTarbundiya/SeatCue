import type { CataloguePage } from '../domain/cataloguePage.js';
import type { Pool, PoolClient } from 'pg';
import { parseSafeDbInt } from '../db/rowParsing.js';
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
  latitude?: number;
  longitude?: number;
  locationLabel?: string;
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
  latitude: number | string | null;
  longitude: number | string | null;
  location_label: string | null;
  distance_km?: string;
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
  seats_available,
  latitude,
  longitude,
  location_label
`;

function toOptionalFiniteNumber(value: number | string | null): number | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return undefined;
  }
  return num === 0 ? 0 : num;
}

function mapEventRow(row: EventDbRow): LockedEventRecord {
  const startsAtDate = new Date(row.starts_at.getTime());
  const dto: EventDto = {
    id: row.id,
    code: row.code,
    name: row.name,
    venue: row.venue,
    category: row.category,
    startsAt: startsAtDate.toISOString(),
    ticketPriceMinor: parseSafeDbInt(row.ticket_price_minor, 'ticket_price_minor'),
    capacity: row.capacity,
    seatsAvailable: row.seats_available
  };

  const latitude = toOptionalFiniteNumber(row.latitude);
  const longitude = toOptionalFiniteNumber(row.longitude);
  if (latitude !== undefined && longitude !== undefined) {
    dto.latitude = latitude;
    dto.longitude = longitude;
  }
  if (row.location_label !== null) {
    dto.locationLabel = row.location_label;
  }

  return {
    startsAtDate,
    dto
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
         seats_available,
         latitude,
         longitude,
         location_label
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $9, $10)
       RETURNING ${EVENT_SELECT_COLUMNS}`,
      [
        input.code,
        input.name,
        input.venue,
        input.category,
        input.startsAt,
        input.ticketPriceMinor,
        input.capacity,
        input.latitude ?? null,
        input.longitude ?? null,
        input.locationLabel ?? null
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

export async function findEventById(
  db: Queryable,
  eventId: string
): Promise<LockedEventRecord | null> {
  const result = await db.query<EventDbRow>(
    `SELECT ${EVENT_SELECT_COLUMNS}
     FROM events
     WHERE id = $1`,
    [eventId]
  );
  const row = result.rows[0];
  return row ? mapEventRow(row) : null;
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
    const hasCoordinatesUpdate =
      input.latitude !== undefined && input.longitude !== undefined;
    const hasLocationLabelUpdate = input.locationLabel !== undefined;
    const result = await client.query<EventDbRow>(
      `UPDATE events
       SET code = $2,
           name = $3,
           venue = $4,
           category = $5,
           starts_at = $6,
           ticket_price_minor = $7,
           latitude = CASE WHEN $8 THEN $9::double precision ELSE latitude END,
           longitude = CASE WHEN $8 THEN $10::double precision ELSE longitude END,
           location_label = CASE WHEN $11 THEN $12::text ELSE location_label END
       WHERE id = $1
       RETURNING ${EVENT_SELECT_COLUMNS}`,
      [
        eventId,
        input.code,
        input.name,
        input.venue,
        input.category,
        input.startsAt,
        input.ticketPriceMinor,
        hasCoordinatesUpdate,
        input.latitude ?? null,
        input.longitude ?? null,
        hasLocationLabelUpdate,
        input.locationLabel ?? null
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
    if (isPgErrorCode(error, '23503') || isPgErrorCode(error, '23001')) {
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
  sampledNow: Date | null,
  filters: EventSearchFilters = {},
  page?: CataloguePage
): Promise<EventDto[]> {
  const conditions: string[] = [sampledNow ? 'starts_at > $1' : 'starts_at > statement_timestamp()'];
  const params: unknown[] = sampledNow ? [sampledNow] : [];
  let distance = '';
  if (page?.availableOnly) conditions.push('seats_available > 0');
  if (page?.nearby) {
    const lat = `$${params.push(page.nearby.lat)}::float8`;
    const lng = `$${params.push(page.nearby.lng)}::float8`;
    // Use the same rounded distance for sorting and keyset continuation.
    // Missing coordinates sort beyond the largest great-circle distance.
    distance = `CASE WHEN latitude IS NULL THEN 21000 ELSE
      round((12742 * asin(sqrt(least(1, greatest(0,
        power(sin(radians(latitude - ${lat})/2),2) +
        cos(radians(${lat})) * cos(radians(latitude)) *
        power(sin(radians(longitude - ${lng})/2),2)
      )))))::numeric, 2) END`;
  }
  if (page?.after) {
    const prefix = distance ? `$${params.push(page.after.distance)}, ` : '';
    params.push(page.after.startsAt, page.after.id);
    conditions.push(`(${distance ? distance + ', ' : ''}starts_at, id) >
      (${prefix}$${params.length - 1}, $${params.length})`);
  }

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

  const limit = page ? `LIMIT $${params.push(page.limit + 1)}` : '';
  const result = await db.query<EventDbRow>(
    `SELECT ${EVENT_SELECT_COLUMNS}${distance ? ', ' + distance + ' AS distance_km' : ''}
     FROM events
     WHERE ${conditions.join(' AND ')}
     ORDER BY ${distance ? 'distance_km, ' : ''}starts_at ASC, id ASC ${limit}`,
    params
  );

  return result.rows.map(row => {
    const dto = mapEventRow(row).dto;
    return row.distance_km !== undefined && row.latitude !== null
      ? { ...dto, distanceKm: Number(row.distance_km) } : dto;
  });
}
