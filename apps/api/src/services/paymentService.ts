import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { sampleDbClock, type ClockFn } from '../db/clock.js';
import { withTransaction } from '../db/pool.js';
import { AppError, validationError, type ApiErrorCode } from '../domain/errors.js';
import type { TestHooks } from '../domain/testHooks.js';
import {
  calculateBookingTotalMinor,
  isEventUpcoming
} from '../domain/validation.js';
import {
  decrementEventSeatsForBooking,
  findBookingWithSeatsById,
  insertBooking,
  type BookingDto
} from '../repositories/bookingRepository.js';
import { findEventById, findEventByIdForUpdate, type EventDto } from '../repositories/eventRepository.js';
import {
  findPaymentOrderByRazorpayOrderIdForUpdate,
  insertPaymentOrder,
  markPaymentOrderPaid,
  markPaymentOrderRefundRequired
} from '../repositories/paymentRepository.js';
import {
  verifyRazorpaySignature,
  type RazorpayClient
} from './razorpayClient.js';

export interface RazorpayGatewayConfig {
  reservationOnly?: boolean;
  keyId: string | null;
  keySecret: string | null;
}

export interface RazorpayPublicConfigDto {
  reservationOnly?: boolean;
  enabled: boolean;
  keyId: string | null;
}

export interface CreateRazorpayOrderResult {
  keyId: string;
  orderId: string;
  amountMinor: number;
  currency: 'INR';
  event: EventDto;
  tickets: number;
  prefill: {
    email: string;
  };
}

export interface VerifyRazorpayPaymentResult {
  booking: BookingDto;
  seatsAvailable: number;
  payment: {
    orderId: string;
    paymentId: string;
    status: 'paid';
  };
}

class PostCaptureConflictError extends Error {
  readonly paymentOrderId: string;
  readonly code: ApiErrorCode;

  constructor(paymentOrderId: string, code: ApiErrorCode, message: string) {
    super(message);
    this.paymentOrderId = paymentOrderId;
    this.code = code;
  }
}

function assertRazorpayConfigured(config: RazorpayGatewayConfig): {
  keyId: string;
  keySecret: string;
} {
  if (!config.keyId || !config.keySecret) {
    throw new AppError(
      503,
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Razorpay payment gateway is not configured on this server.'
    );
  }
  return { keyId: config.keyId, keySecret: config.keySecret };
}

export function getRazorpayPublicConfig(
  config: RazorpayGatewayConfig
): RazorpayPublicConfigDto {
  // A partial gateway configuration or a gateway failure must never enable reservations.
  if (config.reservationOnly && !config.keyId && !config.keySecret) {
    return { enabled: false, keyId: null, reservationOnly: true };
  }
  const enabled = Boolean(config.keyId && config.keySecret);
  return {
    enabled,
    keyId: enabled ? config.keyId : null
  };
}

export async function createRazorpayPaymentOrder(
  pool: Pool,
  deps: {
    gateway: RazorpayGatewayConfig;
    razorpayClient?: RazorpayClient;
    clock?: ClockFn;
  },
  params: {
    userId: string;
    userEmail: string;
    eventId: string;
    tickets: number;
  }
): Promise<CreateRazorpayOrderResult> {
  const { keyId } = assertRazorpayConfigured(deps.gateway);
  if (!deps.razorpayClient) {
    throw new AppError(
      503,
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Razorpay payment gateway client is not configured.'
    );
  }

  const eventRecord = await findEventById(pool, params.eventId);
  if (!eventRecord) {
    throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');
  }

  const sampledNow = await sampleDbClock(pool, deps.clock);
  if (!isEventUpcoming(eventRecord.startsAtDate, sampledNow)) {
    throw new AppError(
      409,
      'EVENT_STARTED',
      'Tickets cannot be booked after the event has started.'
    );
  }

  const amountMinor = calculateBookingTotalMinor(
    eventRecord.dto.ticketPriceMinor,
    params.tickets
  );

  if (amountMinor <= 0) {
    throw validationError(
      'Free events do not require Razorpay payment. Book directly instead.',
      { eventId: 'Free events must be booked directly without payment.' }
    );
  }

  if (eventRecord.dto.seatsAvailable < params.tickets) {
    const seatsMsg =
      eventRecord.dto.seatsAvailable === 1
        ? 'Only 1 ticket remains.'
        : `Only ${eventRecord.dto.seatsAvailable} tickets remain.`;
    throw new AppError(409, 'INSUFFICIENT_SEATS', seatsMsg);
  }

  const receipt = `sc_${crypto.randomUUID().replace(/-/g, '').slice(0, 32)}`;
  const order = await deps.razorpayClient.createOrder({
    amountMinor,
    currency: 'INR',
    receipt,
    notes: {
      eventId: params.eventId,
      userId: params.userId,
      tickets: String(params.tickets)
    }
  });

  await insertPaymentOrder(pool, {
    userId: params.userId,
    eventId: params.eventId,
    tickets: params.tickets,
    unitPriceMinor: eventRecord.dto.ticketPriceMinor,
    amountMinor,
    currency: 'INR',
    razorpayOrderId: order.id
  });

  return {
    keyId,
    orderId: order.id,
    amountMinor,
    currency: 'INR',
    event: eventRecord.dto,
    tickets: params.tickets,
    prefill: {
      email: params.userEmail
    }
  };
}

export async function verifyAndConfirmRazorpayPayment(
  pool: Pool,
  deps: {
    gateway: RazorpayGatewayConfig;
    clock?: ClockFn;
    testHooks?: TestHooks;
  },
  params: {
    userId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }
): Promise<VerifyRazorpayPaymentResult> {
  const { keySecret } = assertRazorpayConfigured(deps.gateway);

  const signatureOk = verifyRazorpaySignature({
    orderId: params.razorpayOrderId,
    paymentId: params.razorpayPaymentId,
    signature: params.razorpaySignature,
    keySecret
  });
  if (!signatureOk) {
    throw new AppError(
      400,
      'INVALID_PAYMENT_SIGNATURE',
      'Invalid Razorpay payment signature.'
    );
  }

  try {
    return await withTransaction(pool, async (client) => {
      const paymentOrder = await findPaymentOrderByRazorpayOrderIdForUpdate(
        client,
        params.razorpayOrderId
      );

      if (!paymentOrder || paymentOrder.userId !== params.userId) {
        throw new AppError(
          404,
          'PAYMENT_ORDER_NOT_FOUND',
          'Payment order not found.'
        );
      }

      if (paymentOrder.status === 'paid' && paymentOrder.bookingId) {
        if (
          paymentOrder.razorpayPaymentId &&
          paymentOrder.razorpayPaymentId !== params.razorpayPaymentId
        ) {
          throw new AppError(
            409,
            'PAYMENT_ORDER_CONFLICT',
            'Payment order has already been settled with a different payment ID.'
          );
        }

        const existing = await findBookingWithSeatsById(client, paymentOrder.bookingId);
        if (!existing) {
          throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
        }

        return {
          booking: existing.booking,
          seatsAvailable: existing.seatsAvailable,
          payment: {
            orderId: paymentOrder.razorpayOrderId,
            paymentId: paymentOrder.razorpayPaymentId ?? params.razorpayPaymentId,
            status: 'paid' as const
          }
        };
      }

      if (paymentOrder.status === 'refund_required') {
        throw new AppError(
          409,
          'PAYMENT_REFUND_REQUIRED',
          `Payment ${paymentOrder.razorpayPaymentId ?? params.razorpayPaymentId} requires a refund because seats could not be allocated.`
        );
      }

      if (paymentOrder.status === 'failed') {
        throw new AppError(
          409,
          'PAYMENT_ORDER_FAILED',
          'Payment order has already failed.'
        );
      }

      const lockedEvent = await findEventByIdForUpdate(client, paymentOrder.eventId);
      if (!lockedEvent) {
        throw new PostCaptureConflictError(
          paymentOrder.id,
          'EVENT_NOT_FOUND',
          `Event not found after payment capture (paymentId: ${params.razorpayPaymentId}). A refund is required.`
        );
      }

      const sampledNow = await sampleDbClock(client, deps.clock);
      if (!isEventUpcoming(lockedEvent.startsAtDate, sampledNow)) {
        throw new PostCaptureConflictError(
          paymentOrder.id,
          'EVENT_STARTED',
          `Tickets cannot be booked after the event has started (paymentId: ${params.razorpayPaymentId}). A refund is required.`
        );
      }

      if (lockedEvent.dto.seatsAvailable < paymentOrder.tickets) {
        const seatsMsg =
          lockedEvent.dto.seatsAvailable === 1
            ? 'Only 1 ticket remains.'
            : `Only ${lockedEvent.dto.seatsAvailable} tickets remain.`;
        throw new PostCaptureConflictError(
          paymentOrder.id,
          'INSUFFICIENT_SEATS',
          `${seatsMsg} Payment ${params.razorpayPaymentId} has been marked for refund.`
        );
      }

      const seatsAvailable = await decrementEventSeatsForBooking(
        client,
        paymentOrder.eventId,
        paymentOrder.tickets
      );

      if (deps.testHooks?.beforeSecondWrite) {
        await deps.testHooks.beforeSecondWrite('book', client);
      }

      const booking = await insertBooking(client, {
        userId: params.userId,
        eventId: paymentOrder.eventId,
        tickets: paymentOrder.tickets,
        unitPriceMinor: paymentOrder.unitPriceMinor,
        totalPriceMinor: paymentOrder.amountMinor,
        bookedAt: sampledNow,
        eventSummary: {
          id: lockedEvent.dto.id,
          code: lockedEvent.dto.code,
          name: lockedEvent.dto.name,
          venue: lockedEvent.dto.venue,
          startsAt: lockedEvent.dto.startsAt
        }
      });

      await markPaymentOrderPaid(client, {
        id: paymentOrder.id,
        razorpayPaymentId: params.razorpayPaymentId,
        razorpaySignature: params.razorpaySignature,
        bookingId: booking.id,
        paidAt: sampledNow
      });

      return {
        booking,
        seatsAvailable,
        payment: {
          orderId: paymentOrder.razorpayOrderId,
          paymentId: params.razorpayPaymentId,
          status: 'paid' as const
        }
      };
    });
  } catch (error: unknown) {
    if (error instanceof PostCaptureConflictError) {
      // Transaction has rolled back and released the row lock; record refund_required in a separate update.
      await markPaymentOrderRefundRequired(pool, {
        id: error.paymentOrderId,
        razorpayPaymentId: params.razorpayPaymentId,
        razorpaySignature: params.razorpaySignature
      });
      throw new AppError(
        error.code === 'EVENT_NOT_FOUND' ? 404 : 409,
        error.code,
        error.message
      );
    }
    throw error;
  }
}
