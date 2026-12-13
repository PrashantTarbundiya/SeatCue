import crypto from 'node:crypto';
import { AppError } from '../domain/errors.js';

export interface RazorpayOrderCreateParams {
  amountMinor: number;
  currency: 'INR';
  receipt: string;
  notes?: Record<string, string>;
}

export interface RazorpayOrderCreateResult {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
}

export interface GatewayPayment {
  id: string;
  order_id: string;
  status: string;
  amount: number;
  currency: string;
  amount_refunded: number;
  captured: boolean;
}

export interface RazorpayClient {
  fetchPayment(paymentId: string): Promise<GatewayPayment>;
  createOrder(params: RazorpayOrderCreateParams): Promise<RazorpayOrderCreateResult>;
}

export interface CreateHttpRazorpayClientOptions {
  keyId: string;
  keySecret: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_RAZORPAY_BASE_URL = 'https://api.razorpay.com/v1';
const DEFAULT_RAZORPAY_TIMEOUT_MS = 10_000;
const HEX_SHA256_REGEX = /^[0-9a-f]{64}$/i;

/**
 * Verifies a Razorpay checkout callback signature using HMAC-SHA256 and
 * constant-time digest comparison without leaking secrets.
 */
export function verifyRazorpaySignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  if (!params.keySecret || !params.orderId || !params.paymentId) {
    return false;
  }
  if (!HEX_SHA256_REGEX.test(params.signature)) {
    return false;
  }

  const expectedDigest = crypto
    .createHmac('sha256', params.keySecret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest();
  const actualDigest = Buffer.from(params.signature, 'hex');

  if (expectedDigest.length !== actualDigest.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedDigest, actualDigest);
}

/**
 * Creates a Razorpay HTTP API client backed by Node 22 fetch and Basic Auth.
 */
export function createHttpRazorpayClient(
  options: CreateHttpRazorpayClientOptions
): RazorpayClient {
  const baseUrl = (options.baseUrl ?? DEFAULT_RAZORPAY_BASE_URL).replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? DEFAULT_RAZORPAY_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? fetch;
  const authToken = Buffer.from(`${options.keyId}:${options.keySecret}`, 'utf8').toString(
    'base64'
  );

  return {
    async fetchPayment(paymentId) {
      try {
        const res = await fetchImpl(`${baseUrl}/payments/${encodeURIComponent(paymentId)}`, {
          headers: { Authorization: `Basic ${authToken}` },
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (!res.ok) throw new Error();
        const data = await res.json() as GatewayPayment;
        if (data.id !== paymentId || typeof data.order_id !== 'string' ||
            typeof data.captured !== 'boolean' || typeof data.status !== 'string' ||
            typeof data.currency !== 'string' ||
            !Number.isSafeInteger(data.amount) || !Number.isSafeInteger(data.amount_refunded)) {
          throw new Error();
        }
        return data;
      } catch {
        throw new AppError(502, 'PAYMENT_GATEWAY_ERROR', 'Could not check the payment. Check My Bookings before retrying.');
      }
    },
    async createOrder(params: RazorpayOrderCreateParams): Promise<RazorpayOrderCreateResult> {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/orders`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            amount: params.amountMinor,
            currency: params.currency,
            receipt: params.receipt,
            ...(params.notes ? { notes: params.notes } : {})
          }),
          signal: AbortSignal.timeout(timeoutMs)
        });
      } catch {
        throw new AppError(
          502,
          'PAYMENT_GATEWAY_ERROR',
          'Unable to reach the payment gateway. Please try again.'
        );
      }

      if (!response.ok) {
        throw new AppError(
          502,
          'PAYMENT_GATEWAY_ERROR',
          'Payment gateway rejected the order request.'
        );
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new AppError(
          502,
          'PAYMENT_GATEWAY_ERROR',
          'Payment gateway returned an invalid response.'
        );
      }

      if (
        typeof payload !== 'object' ||
        payload === null ||
        typeof (payload as { id?: unknown }).id !== 'string' ||
        (payload as { id: string }).id.trim().length === 0
      ) {
        throw new AppError(
          502,
          'PAYMENT_GATEWAY_ERROR',
          'Payment gateway returned an incomplete order payload.'
        );
      }

      const data = payload as {
        id: string;
        amount?: unknown;
        currency?: unknown;
        receipt?: unknown;
        status?: unknown;
      };

      if (typeof data.amount !== 'number' || typeof data.currency !== 'string') {
        throw new AppError(502, 'PAYMENT_GATEWAY_ERROR', 'Incomplete payment order details.');
      }
      return {
        id: data.id,
        amount: data.amount,
        currency: data.currency,
        receipt: typeof data.receipt === 'string' ? data.receipt : params.receipt,
        status: typeof data.status === 'string' ? data.status : 'created'
      };
    }
  };
}
