import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Pool } from 'pg';
import type { ClockFn } from '../db/clock.js';
import { AppError } from '../domain/errors.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { settlePayment } from '../services/paymentService.js';
import type { RazorpayClient } from '../services/razorpayClient.js';

export function paymentWebhook(
  pool: Pool, secret: string | undefined, gateway?: RazorpayClient, clock?: ClockFn
): RequestHandler {
  return asyncHandler(async (req, res) => {
    if (!secret || !gateway) {
      throw new AppError(503, 'PAYMENT_GATEWAY_NOT_CONFIGURED', 'Payment webhook is unavailable.');
    }
    const signature = req.get('X-Razorpay-Signature') ?? '';
    if (!Buffer.isBuffer(req.body) || !/^[a-f\d]{64}$/i.test(signature) ||
        !crypto.timingSafeEqual(crypto.createHmac('sha256', secret).update(req.body).digest(),
          Buffer.from(signature, 'hex'))) {
      throw new AppError(400, 'INVALID_PAYMENT_SIGNATURE', 'Invalid webhook signature.');
    }
    let message;
    try {
      message = JSON.parse(req.body.toString('utf8'));
    } catch {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid webhook body.');
    }
    if (!['payment.captured', 'refund.processed'].includes(message?.event)) {
      res.sendStatus(204);
      return;
    }
    const id = message.event === 'payment.captured'
      ? message.payload?.payment?.entity?.id : message.payload?.refund?.entity?.payment_id;
    if (typeof id !== 'string' || !/^pay_[a-zA-Z0-9_]+$/.test(id)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Missing payment reference.');
    }

    // Read current gateway state. Webhooks may arrive twice or out of order.
    const payment = await gateway.fetchPayment(id);
    if (payment.id !== id) throw new AppError(409, 'PAYMENT_ORDER_CONFLICT', 'Wrong payment reference.');
    if (payment.status === 'refunded' && payment.amount_refunded === payment.amount) {
      // A delayed capture must not issue tickets or report a completed refund
      // ahead of the corresponding refund.processed notification.
      if (message.event !== 'refund.processed') {
        res.sendStatus(204);
        return;
      }
      await pool.query(
        `UPDATE payment_orders SET status='refunded', razorpay_payment_id=$2
         WHERE razorpay_order_id=$1 AND (razorpay_payment_id=$2 OR razorpay_payment_id IS NULL)
           AND status IN ('created','paid','refund_required') AND amount_minor=$3 AND currency=$4`,
        [payment.order_id, payment.id, payment.amount, payment.currency]
      );
    } else if (message.event === 'payment.captured') {
      try {
        await settlePayment(pool, { clock }, payment, null);
      } catch (error) {
        if (!(error instanceof AppError && ['PAYMENT_REFUND_REQUIRED', 'PAYMENT_REFUNDED',
          'PAYMENT_ORDER_NOT_FOUND'].includes(error.code))) throw error;
      }
    } else if (payment.amount_refunded === 0 || payment.amount_refunded === payment.amount) {
      throw new AppError(502, 'PAYMENT_GATEWAY_ERROR', 'Refund confirmation is pending.');
    }
    res.sendStatus(204);
  });
}
