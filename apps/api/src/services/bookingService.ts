import { runMutation } from '../db/mutation.js';
import type { Pool } from 'pg';
import { sampleDbClock, type ClockFn } from '../db/clock.js';
import { withTransaction } from '../db/pool.js';
import { AppError } from '../domain/errors.js';
import type { TestHooks } from '../domain/testHooks.js';
import {
  calculateBookingTotalMinor,
  isEventUpcoming
} from '../domain/validation.js';
import {
  decrementEventSeatsForBooking,
  findBookingByIdForUpdate,
  findBookingEventIdForOwner,
  insertBooking,
  listAdminBookings as fetchAdminBookings,
  listUserBookings,
  markBookingCancelled,
  restoreEventSeatsForCancellation,
  type AdminBookingDto,
  type AdminBookingsFilters,
  type BookingDto
} from '../repositories/bookingRepository.js';
import { findEventByIdForUpdate } from '../repositories/eventRepository.js';

export async function bookEventTickets(
  pool: Pool,
  params: {
    userId: string;
    eventId: string;
    tickets: number;
    allowReservation?: boolean;
    requestKey?: string;
    clock?: ClockFn;
    testHooks?: TestHooks;
  }
): Promise<{ booking: BookingDto; seatsAvailable: number }> {
  const identity = { userId: params.userId, key: params.requestKey };
  return runMutation(pool, identity, `book:${params.eventId}:${params.tickets}`, async (client) => {
    const locked = await findEventByIdForUpdate(client, params.eventId);
    if (!locked) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');
    }

    const sampledNow = await sampleDbClock(client, params.clock);
    if (!isEventUpcoming(locked.startsAtDate, sampledNow)) {
      throw new AppError(
        409,
        'EVENT_STARTED',
        'Tickets cannot be booked after the event has started.'
      );
    }

    if (locked.dto.ticketPriceMinor > 0 && !params.allowReservation) {
      throw new AppError(409, 'PAYMENT_REQUIRED', 'This event requires verified payment. Refresh checkout.');
    }
    const totalPriceMinor = calculateBookingTotalMinor(
      locked.dto.ticketPriceMinor,
      params.tickets
    );

    if (locked.dto.seatsAvailable < params.tickets) {
      const seatsMsg =
        locked.dto.seatsAvailable === 1
          ? 'Only 1 ticket remains.'
          : `Only ${locked.dto.seatsAvailable} tickets remain.`;
      throw new AppError(409, 'INSUFFICIENT_SEATS', seatsMsg);
    }

    const seatsAvailable = await decrementEventSeatsForBooking(
      client,
      params.eventId,
      params.tickets
    );

    if (params.testHooks?.beforeSecondWrite) {
      await params.testHooks.beforeSecondWrite('book', client);
    }

    const booking = await insertBooking(client, {
      userId: params.userId,
      eventId: params.eventId,
      tickets: params.tickets,
      unitPriceMinor: locked.dto.ticketPriceMinor,
      totalPriceMinor,
      bookedAt: sampledNow,
      eventSummary: {
        id: locked.dto.id,
        code: locked.dto.code,
        name: locked.dto.name,
        venue: locked.dto.venue,
        startsAt: locked.dto.startsAt
      }
    });

    return { booking, seatsAvailable };
  });
}

export async function getMyBookings(
  pool: Pool,
  userId: string
): Promise<{ bookings: BookingDto[] }> {
  const bookings = await listUserBookings(pool, userId);
  return { bookings };
}

export interface AdminBookingsSummaryDto {
  totalBookings: number;
  confirmedBookings: number;
  cancelledBookings: number;
  confirmedTickets: number;
  confirmedRevenueMinor: number;
}

export interface AdminBookingsResult {
  bookings: AdminBookingDto[];
  summary: AdminBookingsSummaryDto;
}

function toSafeSummaryInt(total: bigint, fieldName: string): number {
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(
      `Computed admin bookings summary "${fieldName}" (${total.toString()}) exceeds safe integer range.`
    );
  }
  return Number(total);
}

/**
 * Computes summary counts and confirmed totals from the returned booking set using BigInt arithmetic.
 */
export function computeAdminBookingsSummary(
  bookings: readonly AdminBookingDto[]
): AdminBookingsSummaryDto {
  let confirmedBookings = 0;
  let cancelledBookings = 0;
  let confirmedTicketsBigInt = 0n;
  let confirmedRevenueMinorBigInt = 0n;

  for (const booking of bookings) {
    if (booking.status === 'confirmed') {
      confirmedBookings += 1;
      confirmedTicketsBigInt += BigInt(booking.tickets);
      confirmedRevenueMinorBigInt += BigInt(booking.totalPriceMinor);
    } else {
      cancelledBookings += 1;
    }
  }

  return {
    totalBookings: bookings.length,
    confirmedBookings,
    cancelledBookings,
    confirmedTickets: toSafeSummaryInt(confirmedTicketsBigInt, 'confirmedTickets'),
    confirmedRevenueMinor: toSafeSummaryInt(confirmedRevenueMinorBigInt, 'confirmedRevenueMinor')
  };
}

export async function listAdminBookings(
  pool: Pool,
  filters: AdminBookingsFilters = {}
): Promise<AdminBookingsResult> {
  const bookings = await fetchAdminBookings(pool, filters);
  return {
    bookings,
    summary: computeAdminBookingsSummary(bookings)
  };
}

export async function cancelOwnBooking(
  pool: Pool,
  params: {
    userId: string;
    bookingId: string;
    clock?: ClockFn;
    testHooks?: TestHooks;
  }
): Promise<{ booking: BookingDto; seatsAvailable: number }> {
  return withTransaction(pool, async (client) => {
    const eventId = await findBookingEventIdForOwner(
      client,
      params.bookingId,
      params.userId
    );
    if (!eventId) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }

    const lockedEvent = await findEventByIdForUpdate(client, eventId);
    if (!lockedEvent) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }

    const lockedBooking = await findBookingByIdForUpdate(client, params.bookingId);
    if (
      !lockedBooking ||
      lockedBooking.userId !== params.userId ||
      lockedBooking.eventId !== lockedEvent.dto.id
    ) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }

    const sampledNow = await sampleDbClock(client, params.clock);
    if (lockedBooking.status !== 'confirmed') {
      throw new AppError(
        409,
        'BOOKING_ALREADY_CANCELLED',
        'Booking has already been cancelled.'
      );
    }

    if (!isEventUpcoming(lockedEvent.startsAtDate, sampledNow)) {
      throw new AppError(
        409,
        'EVENT_STARTED',
        'Bookings cannot be cancelled after the event has started.'
      );
    }

    const booking = await markBookingCancelled(client, {
      bookingId: params.bookingId,
      userId: params.userId,
      cancelledAt: sampledNow,
      eventSummary: {
        id: lockedEvent.dto.id,
        code: lockedEvent.dto.code,
        name: lockedEvent.dto.name,
        venue: lockedEvent.dto.venue,
        startsAt: lockedEvent.dto.startsAt
      }
    });

    if (params.testHooks?.beforeSecondWrite) {
      await params.testHooks.beforeSecondWrite('cancel', client);
    }

    const refund = await client.query(
      "UPDATE payment_orders SET status='refund_required' WHERE booking_id=$1 AND status='paid'",
      [params.bookingId]
    );
    if (refund.rowCount) booking.refundStatus = 'refund_required';

    const seatsAvailable = await restoreEventSeatsForCancellation(
      client,
      lockedEvent.dto.id,
      lockedBooking.tickets
    );

    return { booking, seatsAvailable };
  });
}
