import type { Pool, PoolClient } from 'pg';
import { parseSafeDbInt } from '../db/rowParsing.js';
import { AppError } from '../domain/errors.js';

export type BookingStatus = 'confirmed' | 'cancelled';

export interface BookingEventSummaryDto {
  id: string;
  code: string;
  name: string;
  venue: string;
  startsAt: string;
}

export interface BookingDto {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPriceMinor: number;
  totalPriceMinor: number;
  bookedAt: string;
  status: BookingStatus;
  cancelledAt: string | null;
  event: BookingEventSummaryDto;
}

interface BookingRow {
  id: string;
  user_id: string;
  event_id: string;
  tickets: number;
  unit_price_minor: string | number;
  total_price_minor: string | number;
  booked_at: Date;
  status: BookingStatus;
  cancelled_at: Date | null;
}

interface BookingWithEventRow extends BookingRow {
  event_code: string;
  event_name: string;
  event_venue: string;
  event_starts_at: Date;
}

type Queryable = Pool | PoolClient;

function mapBookingRow(
  row: BookingRow,
  eventSummary: BookingEventSummaryDto
): BookingDto {
  return {
    id: row.id,
    userId: row.user_id,
    eventId: row.event_id,
    tickets: row.tickets,
    unitPriceMinor: parseSafeDbInt(row.unit_price_minor, 'unit_price_minor'),
    totalPriceMinor: parseSafeDbInt(row.total_price_minor, 'total_price_minor'),
    bookedAt: row.booked_at.toISOString(),
    status: row.status,
    cancelledAt: row.cancelled_at ? row.cancelled_at.toISOString() : null,
    event: eventSummary
  };
}

export async function decrementEventSeatsForBooking(
  client: PoolClient,
  eventId: string,
  tickets: number
): Promise<number> {
  const result = await client.query<{ seats_available: number }>(
    `UPDATE events
     SET seats_available = seats_available - $2
     WHERE id = $1
       AND seats_available >= $2
     RETURNING seats_available`,
    [eventId, tickets]
  );

  const row = result.rows[0];
  if (!row) {
    throw new AppError(409, 'INSUFFICIENT_SEATS', 'Not enough seats remain.');
  }
  return row.seats_available;
}

export async function insertBooking(
  client: PoolClient,
  params: {
    userId: string;
    eventId: string;
    tickets: number;
    unitPriceMinor: number;
    totalPriceMinor: number;
    bookedAt: Date;
    eventSummary: BookingEventSummaryDto;
  }
): Promise<BookingDto> {
  const result = await client.query<BookingRow>(
    `INSERT INTO bookings (
       user_id,
       event_id,
       tickets,
       unit_price_minor,
       total_price_minor,
       booked_at,
       status,
       cancelled_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, 'confirmed', NULL)
     RETURNING
       id,
       user_id,
       event_id,
       tickets,
       unit_price_minor,
       total_price_minor,
       booked_at,
       status,
       cancelled_at`,
    [
      params.userId,
      params.eventId,
      params.tickets,
      params.unitPriceMinor,
      params.totalPriceMinor,
      params.bookedAt
    ]
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error('Booking insertion returned no row.');
  }

  return mapBookingRow(row, params.eventSummary);
}

export async function listUserBookings(
  db: Queryable,
  userId: string
): Promise<BookingDto[]> {
  const result = await db.query<BookingWithEventRow>(
    `SELECT
       b.id,
       b.user_id,
       b.event_id,
       b.tickets,
       b.unit_price_minor,
       b.total_price_minor,
       b.booked_at,
       b.status,
       b.cancelled_at,
       e.code AS event_code,
       e.name AS event_name,
       e.venue AS event_venue,
       e.starts_at AS event_starts_at
     FROM bookings b
     JOIN events e ON e.id = b.event_id
     WHERE b.user_id = $1
     ORDER BY b.booked_at DESC, b.id DESC`,
    [userId]
  );

  return result.rows.map((row) =>
    mapBookingRow(row, {
      id: row.event_id,
      code: row.event_code,
      name: row.event_name,
      venue: row.event_venue,
      startsAt: row.event_starts_at.toISOString()
    })
  );
}
