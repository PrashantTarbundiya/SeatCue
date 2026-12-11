import type { Pool, PoolClient } from 'pg';
import { sampleDbClock, type ClockFn } from '../db/clock.js';
import { withTransaction } from '../db/pool.js';
import { AppError } from '../domain/errors.js';
import {
  calculateBookingTotalMinor,
  isEventUpcoming
} from '../domain/validation.js';
import {
  decrementEventSeatsForBooking,
  insertBooking,
  listUserBookings,
  type BookingDto
} from '../repositories/bookingRepository.js';
import { findEventByIdForUpdate } from '../repositories/eventRepository.js';

export interface BookingTestHooks {
  beforeSecondWrite?: (flow: 'book' | 'cancel', client: PoolClient) => Promise<void> | void;
}

export async function bookEventTickets(
  pool: Pool,
  params: {
    userId: string;
    eventId: string;
    tickets: number;
    clock?: ClockFn;
    testHooks?: BookingTestHooks;
  }
): Promise<{ booking: BookingDto; seatsAvailable: number }> {
  return withTransaction(pool, async (client) => {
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
