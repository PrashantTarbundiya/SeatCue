import type { Pool, PoolClient } from 'pg';
import { parseSafeDbInt } from '../db/rowParsing.js';

export type PaymentOrderStatus = 'created' | 'paid' | 'failed' | 'refund_required' | 'refunded';

export interface PaymentOrderRecord {
  id: string;
  userId: string;
  eventId: string | null;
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
  event_id: string | null;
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
    createdAt: Date;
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
       created_at,
       status
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'created')
     RETURNING ${PAYMENT_ORDER_SELECT_COLUMNS}`,
    [
      params.userId,
      params.eventId,
      params.tickets,
      params.unitPriceMinor,
      params.amountMinor,
      params.currency,
      params.razorpayOrderId,
      params.createdAt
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
    razorpaySignature: string | null;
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
    razorpaySignature: string | null;
  }
): Promise<void> {
  const result = await db.query(
    `UPDATE payment_orders
     SET status = 'refund_required',
         razorpay_payment_id = $2,
         razorpay_signature = $3
     WHERE id = $1
       AND status = 'created'`,
    [params.id, params.razorpayPaymentId, params.razorpaySignature]
  );
  if (result.rowCount !== 1) throw new Error('Could not record refund.');
}

export async function readPaymentOrder(db: Queryable, orderId: string) {
  const result = await db.query<PaymentOrderRow>(
    `SELECT ${PAYMENT_ORDER_SELECT_COLUMNS} FROM payment_orders WHERE razorpay_order_id=$1`, [orderId]
  );
  return result.rows[0] ? mapPaymentOrderRow(result.rows[0]) : null;
}

// The order stays addressable after expiry so a late capture can be refunded.
export const checkoutWindowMs = 15 * 60_000;

export async function hasActiveCheckout(db: Queryable, eventId: string, now: Date) {
  const result = await db.query(
    `SELECT 1 FROM payment_orders WHERE event_id=$1 AND status='created'
       AND created_at > $2 LIMIT 1`, [eventId, new Date(now.getTime() - checkoutWindowMs)]
  );
  return Boolean(result.rowCount);
}
