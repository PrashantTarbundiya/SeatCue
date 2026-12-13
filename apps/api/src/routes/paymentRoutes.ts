import { Router, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import type { ClockFn } from '../db/clock.js';
import type { TestHooks } from '../domain/testHooks.js';
import {
  validateCreateRazorpayOrderInput,
  validateVerifyRazorpayPaymentInput
} from '../domain/validation.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  createRazorpayPaymentOrder,
  getRazorpayPublicConfig,
  verifyAndConfirmRazorpayPayment,
  type RazorpayGatewayConfig
} from '../services/paymentService.js';
import type { RazorpayClient } from '../services/razorpayClient.js';

export interface PaymentRouterDeps {
  pool: Pool;
  requireAuth: RequestHandler;
  gateway: RazorpayGatewayConfig;
  razorpayClient?: RazorpayClient;
  clock?: ClockFn;
  testHooks?: TestHooks;
}

export function createPaymentRouter(deps: PaymentRouterDeps): Router {
  const router = Router();

  router.use(deps.requireAuth);

  router.get('/razorpay/config', (_req, res) => {
    res.status(200).json(getRazorpayPublicConfig(deps.gateway));
  });

  router.post(
    '/razorpay/order',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const input = validateCreateRazorpayOrderInput(req.body ?? {});
      const result = await createRazorpayPaymentOrder(
        deps.pool,
        {
          gateway: deps.gateway,
          razorpayClient: deps.razorpayClient,
          clock: deps.clock
        },
        {
          userId: req.authUser!.id,
          userEmail: req.authUser!.email,
          eventId: input.eventId,
          tickets: input.tickets
        }
      );
      res.status(201).json(result);
    })
  );

  router.post(
    '/razorpay/verify',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const input = validateVerifyRazorpayPaymentInput(req.body ?? {});
      const result = await verifyAndConfirmRazorpayPayment(
        deps.pool,
        {
          gateway: deps.gateway,
          razorpayClient: deps.razorpayClient,
          clock: deps.clock,
          testHooks: deps.testHooks
        },
        {
          userId: req.authUser!.id,
          razorpayOrderId: input.razorpay_order_id,
          razorpayPaymentId: input.razorpay_payment_id,
          razorpaySignature: input.razorpay_signature
        }
      );
      res.status(200).json(result);
    })
  );

  return router;
}
