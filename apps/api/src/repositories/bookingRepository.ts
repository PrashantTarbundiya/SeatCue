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
  refundStatus?: 'refund_required' | 'refunded';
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

export interface AdminBookingDto extends BookingDto {
  customerEmail: string;
}

export interface AdminBookingsFilters {
  eventId?: string;
  status?: BookingStatus;
}

interface BookingRow {
  refund_status?: BookingDto['refundStatus'];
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

interface AdminBookingWithEventRow extends BookingWithEventRow {
  customer_email: string;
}

type Queryable = Pool | PoolClient;

function mapEventSummary(row: BookingWithEventRow): BookingEventSummaryDto {
  return {
    id: row.event_id,
    code: row.event_code,
    name: row.event_name,
    venue: row.event_venue,
    startsAt: row.event_starts_at.toISOString()
  };
}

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
    ...(row.refund_status ? { refundStatus: row.refund_status } : {}),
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

interface BookingWithEventAndSeatsRow extends BookingWithEventRow {
  event_seats_available: number;
}

export async function findBookingWithSeatsById(
  db: Queryable,
  bookingId: string
): Promise<{ booking: BookingDto; seatsAvailable: number } | null> {
  const result = await db.query<BookingWithEventAndSeatsRow>(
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
       e.starts_at AS event_starts_at,
       e.seats_available AS event_seats_available
     FROM bookings b
     JOIN events e ON e.id = b.event_id
     WHERE b.id = $1`,
    [bookingId]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    booking: mapBookingRow(row, mapEventSummary(row)),
    seatsAvailable: row.event_seats_available
  };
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
       e.starts_at AS event_starts_at,
       p.status AS refund_status
     FROM bookings b
     LEFT JOIN payment_orders p ON p.booking_id=b.id AND p.status IN ('refund_required','refunded')
     JOIN events e ON e.id = b.event_id
     WHERE b.user_id = $1
     ORDER BY b.booked_at DESC, b.id DESC`,
    [userId]
  );

  return result.rows.map((row) => mapBookingRow(row, mapEventSummary(row)));
}

export async function listAdminBookings(
  db: Queryable,
  filters: AdminBookingsFilters = {}
): Promise<AdminBookingDto[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.eventId !== undefined) {
    params.push(filters.eventId);
    conditions.push(`b.event_id = $${params.length}`);
  }
  if (filters.status !== undefined) {
    params.push(filters.status);
    conditions.push(`b.status = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const result = await db.query<AdminBookingWithEventRow>(
    `SELECT
       b.id,
       b.user_id,
       u.email AS customer_email,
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
       e.starts_at AS event_starts_at,
       p.status AS refund_status
     FROM bookings b
     LEFT JOIN payment_orders p ON p.booking_id=b.id AND p.status IN ('refund_required','refunded')
     JOIN users u ON u.id = b.user_id
     JOIN events e ON e.id = b.event_id
     ${whereClause}
     ORDER BY b.booked_at DESC, b.id DESC`,
    params
  );

  return result.rows.map((row) => ({
    ...mapBookingRow(row, mapEventSummary(row)),
    customerEmail: row.customer_email
  }));
}

export async function findBookingEventIdForOwner(
  client: PoolClient,
  bookingId: string,
  userId: string
): Promise<string | null> {
  const result = await client.query<{ event_id: string }>(
    `SELECT event_id
     FROM bookings
     WHERE id = $1 AND user_id = $2`,
    [bookingId, userId]
  );
  return result.rows[0]?.event_id ?? null;
}

export interface LockedBookingRecord {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  status: BookingStatus;
}

export async function findBookingByIdForUpdate(
  client: PoolClient,
  bookingId: string
): Promise<LockedBookingRecord | null> {
  const result = await client.query<{
    id: string;
    user_id: string;
    event_id: string;
    tickets: number;
    status: BookingStatus;
  }>(
    `SELECT id, user_id, event_id, tickets, status
     FROM bookings
     WHERE id = $1
     FOR UPDATE`,
    [bookingId]
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    userId: row.user_id,
    eventId: row.event_id,
    tickets: row.tickets,
    status: row.status
  };
}

export async function markBookingCancelled(
  client: PoolClient,
  params: {
    bookingId: string;
    userId: string;
    cancelledAt: Date;
    eventSummary: BookingEventSummaryDto;
  }
): Promise<BookingDto> {
  const result = await client.query<BookingRow>(
    `UPDATE bookings
     SET status = 'cancelled',
         cancelled_at = $3
     WHERE id = $1
       AND user_id = $2
       AND status = 'confirmed'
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
    [params.bookingId, params.userId, params.cancelledAt]
  );

  const row = result.rows[0];
  if (!row) {
    throw new AppError(
      409,
      'BOOKING_ALREADY_CANCELLED',
      'Booking has already been cancelled.'
    );
  }
  return mapBookingRow(row, params.eventSummary);
}

export async function restoreEventSeatsForCancellation(
  client: PoolClient,
  eventId: string,
  tickets: number
): Promise<number> {
  const result = await client.query<{ seats_available: number }>(
    `UPDATE events
     SET seats_available = seats_available + $2
     WHERE id = $1
     RETURNING seats_available`,
    [eventId, tickets]
  );
  const row = result.rows[0];
  if (!row) {
    throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');
  }
  return row.seats_available;
}
