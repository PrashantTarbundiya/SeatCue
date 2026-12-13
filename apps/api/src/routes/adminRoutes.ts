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

  // Includes captures without a booking, which are absent from ticket sales.
  router.get('/refunds', deps.requireAuth, deps.requireAdmin, asyncHandler(async (_req, res) => {
    const queue = await deps.pool.query(
      `SELECT razorpay_payment_id AS "paymentId", booking_id AS "bookingId",
              amount_minor::text AS "amountMinor", currency, created_at AS "createdAt"
       FROM payment_orders WHERE status='refund_required' ORDER BY created_at, id LIMIT 100`
    );
    res.status(200).json({ refunds: queue.rows });
  }));

  return router;
}
