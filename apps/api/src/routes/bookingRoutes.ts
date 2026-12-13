import { Router, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { validateBookEventInput, validateUuidParam } from '../domain/validation.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { ClockFn } from '../db/clock.js';
import type { TestHooks } from '../domain/testHooks.js';
import {
  bookEventTickets,
  cancelOwnBooking,
  getMyBookings
} from '../services/bookingService.js';

export interface BookingHandlersDeps {
  allowReservation: boolean;
  pool: Pool;
  clock?: ClockFn;
  testHooks?: TestHooks;
}

export function createBookEventHandler(deps: BookingHandlersDeps): RequestHandler {
  return asyncHandler(async (req: AuthenticatedRequest, res) => {
    const eventId = validateUuidParam(req.params.id, 'id');
    const input = validateBookEventInput(req.body ?? {});
    const result = await bookEventTickets(deps.pool, {
      userId: req.authUser!.id,
      eventId,
      tickets: input.tickets,
      allowReservation: deps.allowReservation,
      requestKey: req.get('Idempotency-Key'),
      clock: deps.clock,
      testHooks: deps.testHooks
    });
    res.status(201).json(result);
  });
}

export function createBookingRouter(deps: {
  pool: Pool;
  requireAuth: RequestHandler;
  clock?: ClockFn;
  testHooks?: TestHooks;
}): Router {
  const router = Router();

  router.get(
    '/me',
    deps.requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const result = await getMyBookings(deps.pool, req.authUser!.id);
      res.status(200).json(result);
    })
  );

  router.post(
    '/:id/cancel',
    deps.requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const bookingId = validateUuidParam(req.params.id, 'id');
      const result = await cancelOwnBooking(deps.pool, {
        userId: req.authUser!.id,
        bookingId,
        clock: deps.clock,
        testHooks: deps.testHooks
      });
      res.status(200).json(result);
    })
  );

  return router;
}
