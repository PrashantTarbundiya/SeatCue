import { Router, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { validateAdminBookingsQuery } from '../domain/validation.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { listAdminBookings } from '../services/bookingService.js';

export interface AdminRouterDeps {
  pool: Pool;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

export function createAdminRouter(deps: AdminRouterDeps): Router {
  const router = Router();

  router.get(
    '/bookings',
    deps.requireAuth,
    deps.requireAdmin,
    asyncHandler(async (req, res) => {
      const filters = validateAdminBookingsQuery(req.query as Record<string, unknown>);
      const result = await listAdminBookings(deps.pool, filters);
      res.status(200).json(result);
    })
  );

  return router;
}
