import { cataloguePage } from '../domain/cataloguePage.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { Router, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import type { ClockFn } from '../db/clock.js';
import type { TestHooks } from '../domain/testHooks.js';
import {
  validateAddSeatsInput,
  validateCreateEventInput,
  validateEventSearchQuery,
  validateUpdateEventInput,
  validateUuidParam
} from '../domain/validation.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  addSeatsToEvent,
  createEvent,
  deleteEventById,
  listUpcomingCatalogue,
  searchUpcomingCatalogue,
  updateEventDetails
} from '../services/eventService.js';

export interface EventRouterDeps {
  pool: Pool;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
  clock?: ClockFn;
  testHooks?: TestHooks;
  bookHandler: RequestHandler;
}

export function createEventRouter(deps: EventRouterDeps): Router {
  const router = Router();

  router.get(
    '/',
    deps.requireAuth,
    asyncHandler(async (req, res) => {
      const result = await listUpcomingCatalogue(deps.pool, deps.clock,
        cataloguePage(req.query));
      res.status(200).json(result);
    })
  );

  router.get(
    '/search',
    deps.requireAuth,
    asyncHandler(async (req, res) => {
      const filters = validateEventSearchQuery(req.query as Record<string, unknown>);
      const result = await searchUpcomingCatalogue(deps.pool, filters, deps.clock,
        cataloguePage(req.query));
      res.status(200).json(result);
    })
  );

  router.post(
    '/',
    deps.requireAuth,
    deps.requireAdmin,
    asyncHandler(async (req, res) => {
      const input = validateCreateEventInput(req.body ?? {});
      const result = await createEvent(deps.pool, input, deps.clock, deps.testHooks);
      res.status(201).json(result);
    })
  );

  router.put(
    '/:id',
    deps.requireAuth,
    deps.requireAdmin,
    asyncHandler(async (req, res) => {
      const eventId = validateUuidParam(req.params.id, 'id');
      const input = validateUpdateEventInput(req.body ?? {});
      const result = await updateEventDetails(
        deps.pool,
        eventId,
        input,
        deps.clock,
        deps.testHooks
      );
      res.status(200).json(result);
    })
  );

  router.delete(
    '/:id',
    deps.requireAuth,
    deps.requireAdmin,
    asyncHandler(async (req, res) => {
      const eventId = validateUuidParam(req.params.id, 'id');
      await deleteEventById(deps.pool, eventId, deps.clock);
      res.status(204).send();
    })
  );

  router.post(
    '/:id/add-seats',
    deps.requireAuth,
    deps.requireAdmin,
    asyncHandler(async (req, res) => {
      const eventId = validateUuidParam(req.params.id, 'id');
      const input = validateAddSeatsInput(req.body ?? {});
      const result = await addSeatsToEvent(deps.pool, eventId, input, deps.clock, {
        userId: (req as AuthenticatedRequest).authUser!.id,
        key: req.get('Idempotency-Key')
      });
      res.status(200).json(result);
    })
  );

  router.post('/:id/book', deps.requireAuth, deps.bookHandler);

  return router;
}
