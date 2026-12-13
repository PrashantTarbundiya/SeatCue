import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { sampleDbClock, type ClockFn } from '../db/clock.js';
import { withTransaction } from '../db/pool.js';
import { AppError, validationError } from '../domain/errors.js';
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
  checkoutWindowMs,
  readPaymentOrder,
  findPaymentOrderByRazorpayOrderIdForUpdate,
  insertPaymentOrder,
  markPaymentOrderPaid,
  markPaymentOrderRefundRequired
} from '../repositories/paymentRepository.js';
import {
  verifyRazorpaySignature,
  type GatewayPayment,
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

  if (order.amount !== amountMinor || order.currency !== 'INR') {
    throw new AppError(502, 'PAYMENT_GATEWAY_ERROR', 'The payment order amount is incorrect.');
  }
  // Do not hold a row lock during network I/O. Revalidate before publishing the order.
  await withTransaction(pool, async client => {
    const current = await findEventByIdForUpdate(client, params.eventId);
    const now = await sampleDbClock(client, deps.clock);
    if (!current || current.dto.startsAt !== eventRecord.dto.startsAt ||
        current.dto.ticketPriceMinor !== eventRecord.dto.ticketPriceMinor ||
        !isEventUpcoming(current.startsAtDate, now) || current.dto.seatsAvailable < params.tickets) {
      throw new AppError(409, 'PAYMENT_ORDER_CONFLICT', 'This listing changed. Refresh before paying.');
    }
    await insertPaymentOrder(client, {
      userId: params.userId, eventId: params.eventId, tickets: params.tickets,
      unitPriceMinor: current.dto.ticketPriceMinor, amountMinor,
      currency: 'INR', razorpayOrderId: order.id, createdAt: now
    });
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
    razorpayClient?: RazorpayClient;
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

  const previous = await readPaymentOrder(pool, params.razorpayOrderId);
  if (!previous || previous.userId !== params.userId) {
    throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', 'Payment order not found.');
  }
  if (!deps.razorpayClient) {
    throw new AppError(503, 'PAYMENT_GATEWAY_NOT_CONFIGURED', 'Payment verification is unavailable.');
  }

  const payment = await deps.razorpayClient.fetchPayment(params.razorpayPaymentId);
  if (payment.id !== params.razorpayPaymentId || payment.order_id !== params.razorpayOrderId) {
    throw new AppError(409, 'PAYMENT_ORDER_CONFLICT', 'Payment and order do not match.');
  }
  return settlePayment(pool, deps, payment, params.razorpaySignature, previous.eventId);
}

// Both authenticated callbacks and signed webhook deliveries use this transition.
// Lock the event before the payment row, matching cancellation and deletion.
export async function settlePayment(
  pool: Pool,
  deps: { clock?: ClockFn; testHooks?: TestHooks },
  payment: GatewayPayment,
  signature: string | null,
  knownEventId?: string | null
): Promise<VerifyRazorpayPaymentResult> {
  const eventId = knownEventId === undefined
    ? (await readPaymentOrder(pool, payment.order_id))?.eventId : knownEventId;
  if (eventId === undefined) throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', 'Payment order not found.');
  const result = await withTransaction(pool, async client => {
    const event = eventId ? await findEventByIdForUpdate(client, eventId) : null;
    const order = await findPaymentOrderByRazorpayOrderIdForUpdate(client, payment.order_id);
    if (!order || (event && order.eventId !== event.dto.id) || payment.amount !== order.amountMinor || payment.currency !== order.currency ||
        (order.razorpayPaymentId && payment.id !== order.razorpayPaymentId)) {
      throw new AppError(409, 'PAYMENT_ORDER_CONFLICT', 'Payment details do not match this order.');
    }
    if (order.status === 'refunded') {
      throw new AppError(409, 'PAYMENT_REFUNDED', 'This payment has been refunded.');
    }
    const refundMessage = `Payment ${payment.id} requires a refund. Do not pay again. Contact the organiser with this reference.`;
    if (order.status === 'refund_required') {
      throw new AppError(409, 'PAYMENT_REFUND_REQUIRED', refundMessage);
    }
    if (order.status === 'failed') {
      throw new AppError(409, 'PAYMENT_ORDER_FAILED', 'Payment order has failed.');
    }
    if (!payment.captured || payment.status !== 'captured' || payment.amount_refunded !== 0) {
      throw new AppError(409, 'PAYMENT_PENDING', 'Payment is not confirmed. Check My Bookings before retrying.');
    }
    const summary = { orderId: order.razorpayOrderId, paymentId: payment.id, status: 'paid' as const };
    if (order.status === 'paid' && order.bookingId) {
      const existing = await findBookingWithSeatsById(client, order.bookingId);
      if (!existing) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
      return { ...existing, payment: summary };
    }
    const now = await sampleDbClock(client, deps.clock);
    if (!event || !isEventUpcoming(event.startsAtDate, now) ||
        now.getTime() >= order.createdAt.getTime() + checkoutWindowMs ||
        event.dto.seatsAvailable < order.tickets) {
      await markPaymentOrderRefundRequired(client, {
        id: order.id, razorpayPaymentId: payment.id, razorpaySignature: signature
      });
      // Return the error as data so the refund decision commits before the HTTP error.
      return new AppError(409, 'PAYMENT_REFUND_REQUIRED', refundMessage);
    }
    const { id, code, name, venue, startsAt } = event.dto;
    const seatsAvailable = await decrementEventSeatsForBooking(client, id, order.tickets);
    await deps.testHooks?.beforeSecondWrite?.('book', client);
    const booking = await insertBooking(client, {
      userId: order.userId, eventId: id, tickets: order.tickets,
      unitPriceMinor: order.unitPriceMinor, totalPriceMinor: order.amountMinor, bookedAt: now,
      eventSummary: { id, code, name, venue, startsAt }
    });
    await markPaymentOrderPaid(client, {
      id: order.id, razorpayPaymentId: payment.id, razorpaySignature: signature,
      bookingId: booking.id, paidAt: now
    });
    return { booking, seatsAvailable, payment: summary };
  });
  if (result instanceof AppError) throw result;
  return result;
}
