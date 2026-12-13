import { cataloguePage } from '../domain/cataloguePage.js';
import { Router } from 'express';
import type { Pool } from 'pg';
import type { ClockFn } from '../db/clock.js';
import { validatePublicEventsQuery } from '../domain/validation.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { listPublicUpcomingEvents } from '../services/eventService.js';

export interface PublicEventRouterDeps {
  pool: Pool;
  clock?: ClockFn;
}

export function createPublicEventRouter(deps: PublicEventRouterDeps): Router {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const { userLocation } = validatePublicEventsQuery(
        req.query as Record<string, unknown>
      );
      const result = await listPublicUpcomingEvents(deps.pool, userLocation, deps.clock,
        cataloguePage(req.query));
      res.status(200).json(result);
    })
  );

  return router;
}
