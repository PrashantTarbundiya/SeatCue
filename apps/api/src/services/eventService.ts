import type { CataloguePage } from '../domain/cataloguePage.js';
import { hasActiveCheckout } from '../repositories/paymentRepository.js';
import { runMutation, type MutationKey } from '../db/mutation.js';
import type { Pool } from 'pg';
import { sampleDbClock, type ClockFn } from '../db/clock.js';
import { withTransaction } from '../db/pool.js';
import { AppError, validationError } from '../domain/errors.js';
import { computeHaversineDistanceKm } from '../domain/geo.js';
import type { TestHooks } from '../domain/testHooks.js';
import {
  PG_INT_MAX,
  isEventUpcoming,
  type AddSeatsInput,
  type CreateEventInput,
  type EventSearchFilters,
  type GeoCoordinates,
  type UpdateEventInput
} from '../domain/validation.js';
import {
  addEventSeats,
  deleteUnusedEvent,
  findEventByIdForUpdate,
  hasAnyEventBookings,
  insertEvent,
  searchUpcomingEvents,
  updateEvent,
  type EventDto
} from '../repositories/eventRepository.js';

export async function createEvent(
  pool: Pool,
  input: CreateEventInput,
  clock?: ClockFn,
  testHooks?: TestHooks
): Promise<{ event: EventDto }> {
  return withTransaction(pool, async (client) => {
    const sampledNow = await sampleDbClock(client, clock);
    if (!isEventUpcoming(input.startsAt, sampledNow)) {
      throw validationError('Event start time must be in the future.', {
        startsAt: 'Event start time must be in the future.'
      });
    }

    if (testHooks?.beforeEventInsert) {
      await testHooks.beforeEventInsert();
    }

    const event = await insertEvent(client, input);
    return { event };
  });
}

export async function listUpcomingCatalogue(pool: Pool, clock?: ClockFn, page?: CataloguePage) {
  return searchUpcomingCatalogue(pool, {}, clock, page);
}

export interface PublicEventDto extends EventDto {
  distanceKm?: number;
}

export async function listPublicUpcomingEvents(
  pool: Pool,
  userLocation: GeoCoordinates | null,
  clock?: ClockFn,
  page?: CataloguePage
): Promise<{ events: PublicEventDto[]; userLocation: GeoCoordinates | null; nextCursor?: string }> {
  if (!userLocation || page) {
    return { ...await listUpcomingCatalogue(pool, clock, page), userLocation };
  }
  const { events: upcoming } = await listUpcomingCatalogue(pool, clock);

  const withDistances: PublicEventDto[] = upcoming.map((event) => {
    if (event.latitude !== undefined && event.longitude !== undefined) {
      return {
        ...event,
        distanceKm: computeHaversineDistanceKm(userLocation, {
          lat: event.latitude,
          lng: event.longitude
        })
      };
    }
    return { ...event };
  });

  withDistances.sort((a, b) => {
    const aPinned = a.distanceKm !== undefined;
    const bPinned = b.distanceKm !== undefined;
    if (aPinned !== bPinned) {
      return aPinned ? -1 : 1;
    }
    if (aPinned && bPinned && a.distanceKm !== b.distanceKm) {
      return a.distanceKm! - b.distanceKm!;
    }
    const startDiff = Date.parse(a.startsAt) - Date.parse(b.startsAt);
    if (startDiff !== 0) {
      return startDiff;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return {
    events: withDistances,
    userLocation
  };
}

export async function searchUpcomingCatalogue(
  pool: Pool,
  filters: EventSearchFilters,
  clock?: ClockFn,
  page?: CataloguePage
): Promise<{ events: EventDto[]; nextCursor?: string }> {
  const events = await searchUpcomingEvents(pool, clock ? await sampleDbClock(pool, clock) : null, filters, page);
  if (!page || events.length <= page.limit) return { events };
  events.pop();
  const last: PublicEventDto = events[events.length - 1]!;
  const suffix = page.nearby ? `|${last.distanceKm ?? 21000}` : '';
  return { events, nextCursor: `${last.startsAt}|${last.id}${suffix}` };
}

export async function updateEventDetails(
  pool: Pool,
  eventId: string,
  input: UpdateEventInput,
  clock?: ClockFn,
  testHooks?: TestHooks
): Promise<{ event: EventDto }> {
  return withTransaction(pool, async (client) => {
    const existing = await findEventByIdForUpdate(client, eventId);
    if (!existing) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');
    }

    const sampledNow = await sampleDbClock(client, clock);
    if (!isEventUpcoming(existing.startsAtDate, sampledNow)) {
      throw new AppError(409, 'EVENT_STARTED', 'Started events cannot be edited.');
    }

    if (!isEventUpcoming(input.startsAt, sampledNow)) {
      throw validationError('Event start time must be in the future.', {
        startsAt: 'Event start time must be in the future.'
      });
    }

    if (input.startsAt.getTime() !== existing.startsAtDate.getTime()) {
      if (await hasActiveCheckout(client, eventId, sampledNow)) {
        throw new AppError(409, 'EVENT_CHECKOUT_ACTIVE', 'An active checkout prevents rescheduling for up to 15 minutes.');
      }
      const hasBookings = await hasAnyEventBookings(client, eventId);
      if (hasBookings) {
        throw new AppError(
          409,
          'EVENT_START_LOCKED',
          'Start time cannot be changed once bookings exist.'
        );
      }
    }

    if (testHooks?.beforeEventUpdate) {
      await testHooks.beforeEventUpdate();
    }

    const event = await updateEvent(client, eventId, input);
    return { event };
  });
}

export async function deleteEventById(pool: Pool, eventId: string, clock?: ClockFn): Promise<void> {
  await withTransaction(pool, async (client) => {
    const existing = await findEventByIdForUpdate(client, eventId);
    if (!existing) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');
    }

    const hasBookings = await hasAnyEventBookings(client, eventId);
    if (hasBookings) {
      throw new AppError(
        409,
        'EVENT_HAS_BOOKINGS',
        'Events with booking history cannot be deleted.'
      );
    }

    if (await hasActiveCheckout(client, eventId, await sampleDbClock(client, clock))) {
      throw new AppError(409, 'EVENT_CHECKOUT_ACTIVE', 'An active checkout prevents deletion for up to 15 minutes.');
    }
    const deleted = await deleteUnusedEvent(client, eventId);
    if (!deleted) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');
    }
  });
}

export async function addSeatsToEvent(
  pool: Pool,
  eventId: string,
  input: AddSeatsInput,
  clock?: ClockFn,
  mutation?: MutationKey
): Promise<{ event: EventDto }> {
  return runMutation(pool, mutation, `add:${eventId}:${input.seats}`, async (client) => {
    const existing = await findEventByIdForUpdate(client, eventId);
    if (!existing) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');
    }

    const sampledNow = await sampleDbClock(client, clock);
    if (!isEventUpcoming(existing.startsAtDate, sampledNow)) {
      throw new AppError(
        409,
        'EVENT_STARTED',
        'Seats cannot be added after an event has started.'
      );
    }

    if (existing.dto.capacity + input.seats > PG_INT_MAX) {
      throw new AppError(
        409,
        'CAPACITY_LIMIT',
        'Adding these seats would exceed the maximum event capacity.'
      );
    }

    const event = await addEventSeats(client, eventId, input.seats);
    return { event };
  });
}
