import { Router, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { validateBookEventInput, validateUuidParam } from '../domain/validation.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { ClockFn } from '../db/clock.js';
import {
  bookEventTickets,
  getMyBookings,
  type BookingTestHooks
} from '../services/bookingService.js';

export interface BookingHandlersDeps {
  pool: Pool;
  clock?: ClockFn;
  testHooks?: BookingTestHooks;
}

export function createBookEventHandler(deps: BookingHandlersDeps): RequestHandler {
  return asyncHandler(async (req: AuthenticatedRequest, res) => {
    const eventId = validateUuidParam(req.params.id, 'id');
    const input = validateBookEventInput(req.body ?? {});
    const result = await bookEventTickets(deps.pool, {
      userId: req.authUser!.id,
      eventId,
      tickets: input.tickets,
      clock: deps.clock,
      testHooks: deps.testHooks
    });
    res.status(201).json(result);
  });
}

export function createBookingRouter(deps: {
  pool: Pool;
  requireAuth: RequestHandler;
  cancelHandler: RequestHandler;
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

  router.post('/:id/cancel', deps.requireAuth, deps.cancelHandler);

  return router;
}
