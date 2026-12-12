import type { Pool, PoolClient } from 'pg';
import { parseSafeDbInt } from '../db/rowParsing.js';

export type PaymentOrderStatus = 'created' | 'paid' | 'failed' | 'refund_required';

export interface PaymentOrderRecord {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPriceMinor: number;
  amountMinor: number;
  currency: 'INR';
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  razorpaySignature: string | null;
  status: PaymentOrderStatus;
  bookingId: string | null;
  createdAt: Date;
  paidAt: Date | null;
}

interface PaymentOrderRow {
  id: string;
  user_id: string;
  event_id: string;
  tickets: number;
  unit_price_minor: string | number;
  amount_minor: string | number;
  currency: 'INR';
  razorpay_order_id: string;
  razorpay_payment_id: string | null;
  razorpay_signature: string | null;
  status: PaymentOrderStatus;
  booking_id: string | null;
  created_at: Date;
  paid_at: Date | null;
}

type Queryable = Pool | PoolClient;

const PAYMENT_ORDER_SELECT_COLUMNS = `
  id,
  user_id,
  event_id,
  tickets,
  unit_price_minor,
  amount_minor,
  currency,
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature,
  status,
  booking_id,
  created_at,
  paid_at
`;

function mapPaymentOrderRow(row: PaymentOrderRow): PaymentOrderRecord {
  return {
    id: row.id,
    userId: row.user_id,
    eventId: row.event_id,
    tickets: row.tickets,
    unitPriceMinor: parseSafeDbInt(row.unit_price_minor, 'unit_price_minor'),
    amountMinor: parseSafeDbInt(row.amount_minor, 'amount_minor'),
    currency: row.currency,
    razorpayOrderId: row.razorpay_order_id,
    razorpayPaymentId: row.razorpay_payment_id,
    razorpaySignature: row.razorpay_signature,
    status: row.status,
    bookingId: row.booking_id,
    createdAt: new Date(row.created_at.getTime()),
    paidAt: row.paid_at ? new Date(row.paid_at.getTime()) : null
  };
}

export async function insertPaymentOrder(
  db: Queryable,
  params: {
    userId: string;
    eventId: string;
    tickets: number;
    unitPriceMinor: number;
    amountMinor: number;
    currency: 'INR';
    razorpayOrderId: string;
  }
): Promise<PaymentOrderRecord> {
  const result = await db.query<PaymentOrderRow>(
    `INSERT INTO payment_orders (
       user_id,
       event_id,
       tickets,
       unit_price_minor,
       amount_minor,
       currency,
       razorpay_order_id,
       status
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'created')
     RETURNING ${PAYMENT_ORDER_SELECT_COLUMNS}`,
    [
      params.userId,
      params.eventId,
      params.tickets,
      params.unitPriceMinor,
      params.amountMinor,
      params.currency,
      params.razorpayOrderId
    ]
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error('Payment order insertion returned no row.');
  }
  return mapPaymentOrderRow(row);
}

export async function findPaymentOrderByRazorpayOrderIdForUpdate(
  client: PoolClient,
  razorpayOrderId: string
): Promise<PaymentOrderRecord | null> {
  const result = await client.query<PaymentOrderRow>(
    `SELECT ${PAYMENT_ORDER_SELECT_COLUMNS}
     FROM payment_orders
     WHERE razorpay_order_id = $1
     FOR UPDATE`,
    [razorpayOrderId]
  );
  const row = result.rows[0];
  return row ? mapPaymentOrderRow(row) : null;
}

export async function markPaymentOrderPaid(
  client: PoolClient,
  params: {
    id: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
    bookingId: string;
    paidAt: Date;
  }
): Promise<PaymentOrderRecord> {
  const result = await client.query<PaymentOrderRow>(
    `UPDATE payment_orders
     SET status = 'paid',
         razorpay_payment_id = $2,
         razorpay_signature = $3,
         booking_id = $4,
         paid_at = $5
     WHERE id = $1
       AND status = 'created'
     RETURNING ${PAYMENT_ORDER_SELECT_COLUMNS}`,
    [
      params.id,
      params.razorpayPaymentId,
      params.razorpaySignature,
      params.bookingId,
      params.paidAt
    ]
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error('Payment order status update to paid affected no rows.');
  }
  return mapPaymentOrderRow(row);
}

export async function markPaymentOrderRefundRequired(
  db: Queryable,
  params: {
    id: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }
): Promise<void> {
  await db.query(
    `UPDATE payment_orders
     SET status = 'refund_required',
         razorpay_payment_id = $2,
         razorpay_signature = $3
     WHERE id = $1
       AND status = 'created'`,
    [params.id, params.razorpayPaymentId, params.razorpaySignature]
  );
}
