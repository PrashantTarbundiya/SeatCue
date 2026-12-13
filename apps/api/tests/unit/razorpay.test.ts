import { getRazorpayPublicConfig } from '../../src/services/paymentService.js';
import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadAppConfig } from '../../src/config.js';
import { loadRepoEnv } from '../../src/db/pool.js';
import { AppError } from '../../src/domain/errors.js';
import {
  validateCreateRazorpayOrderInput,
  validateVerifyRazorpayPaymentInput
} from '../../src/domain/validation.js';
import {
  createHttpRazorpayClient,
  verifyRazorpaySignature
} from '../../src/services/razorpayClient.js';

describe('Razorpay unit tests (config, validation, HTTP client, HMAC-SHA256 signature)', () => {
  it('only offers reservation mode when explicitly enabled with both gateway keys absent', () => {
    const local = { keyId: null, keySecret: null, reservationOnly: true };
    expect(getRazorpayPublicConfig(local)).toEqual({ enabled: false, keyId: null, reservationOnly: true });
    for (const gateway of [
      { ...local, reservationOnly: false },
      { ...local, keyId: 'test' },
      { ...local, keySecret: 'secret' },
      { ...local, keyId: 'test', keySecret: 'secret' }
    ]) {
      expect(getRazorpayPublicConfig(gateway)).not.toHaveProperty('reservationOnly');
    }
  });

  loadRepoEnv();
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalRzpKeyId = process.env.RAZORPAY_KEY_ID;
  const originalRzpKeySecret = process.env.RAZORPAY_KEY_SECRET;

  afterEach(() => {
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
    if (originalRzpKeyId === undefined) {
      delete process.env.RAZORPAY_KEY_ID;
    } else {
      process.env.RAZORPAY_KEY_ID = originalRzpKeyId;
    }
    if (originalRzpKeySecret === undefined) {
      delete process.env.RAZORPAY_KEY_SECRET;
    } else {
      process.env.RAZORPAY_KEY_SECRET = originalRzpKeySecret;
    }
    vi.restoreAllMocks();
  });

  it('loads optional Razorpay keys from env and allows explicit null overrides', () => {
    loadRepoEnv();
    process.env.JWT_SECRET = 'test-jwt-secret-with-at-least-32-characters-long';
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;

    const unconfigured = loadAppConfig();
    expect(unconfigured.razorpayKeyId).toBeNull();
    expect(unconfigured.razorpayKeySecret).toBeNull();

    process.env.RAZORPAY_KEY_ID = ' rzp_test_123456 ';
    process.env.RAZORPAY_KEY_SECRET = ' secret_abc_999 ';
    const configured = loadAppConfig();
    expect(configured.razorpayKeyId).toBe('rzp_test_123456');
    expect(configured.razorpayKeySecret).toBe('secret_abc_999');

    const forcedOff = loadAppConfig({ razorpayKeyId: null, razorpayKeySecret: null });
    expect(forcedOff.razorpayKeyId).toBeNull();
    expect(forcedOff.razorpayKeySecret).toBeNull();
  });

  it('validates create-order and verify-payment payloads strictly', () => {
    const validEventId = 'A1B2C3D4-E5F6-4789-ABCD-0123456789EF';
    expect(validateCreateRazorpayOrderInput({ eventId: validEventId, tickets: 2 })).toEqual({
      eventId: validEventId.toLowerCase(),
      tickets: 2
    });

    expect(() => validateCreateRazorpayOrderInput(null)).toThrow(AppError);
    expect(() => validateCreateRazorpayOrderInput({ eventId: 'not-a-uuid', tickets: 1 })).toThrow(
      AppError
    );
    expect(() => validateCreateRazorpayOrderInput({ eventId: validEventId, tickets: 0 })).toThrow(
      AppError
    );
    expect(() => validateCreateRazorpayOrderInput({ eventId: validEventId, tickets: 1.5 })).toThrow(
      AppError
    );
    expect(() =>
      validateCreateRazorpayOrderInput({ eventId: validEventId, tickets: 1, extra: 'bad' })
    ).toThrow(AppError);

    expect(
      validateVerifyRazorpayPaymentInput({
        razorpay_order_id: ' order_123 ',
        razorpay_payment_id: ' pay_456 ',
        razorpay_signature: ` ${'a'.repeat(64)} `
      })
    ).toEqual({
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_456',
      razorpay_signature: 'a'.repeat(64)
    });

    expect(() => validateVerifyRazorpayPaymentInput({})).toThrow(AppError);
    expect(() =>
      validateVerifyRazorpayPaymentInput({
        razorpay_order_id: 'order_123',
        razorpay_payment_id: '   ',
        razorpay_signature: 'sig'
      })
    ).toThrow(AppError);
    expect(() =>
      validateVerifyRazorpayPaymentInput({
        razorpay_order_id: 'order_123',
        razorpay_payment_id: 'pay_456',
        razorpay_signature: 'sig',
        amountMinor: 100
      })
    ).toThrow(AppError);
  });

  it('verifies Razorpay HMAC-SHA256 signatures in constant time and rejects mismatches', () => {
    const orderId = 'order_Q1234567890';
    const paymentId = 'pay_R0987654321';
    const keySecret = 'rzp_test_secret_very_confidential';
    const validSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    expect(
      verifyRazorpaySignature({
        orderId,
        paymentId,
        signature: validSignature,
        keySecret
      })
    ).toBe(true);

    // Tampered single hex character
    const tampered =
      (validSignature[0] === 'a' ? 'b' : 'a') + validSignature.slice(1);
    expect(
      verifyRazorpaySignature({
        orderId,
        paymentId,
        signature: tampered,
        keySecret
      })
    ).toBe(false);

    // Wrong length / non-hex / empty / wrong secret / swapped orderId
    expect(
      verifyRazorpaySignature({ orderId, paymentId, signature: 'short', keySecret })
    ).toBe(false);
    expect(
      verifyRazorpaySignature({
        orderId,
        paymentId,
        signature: 'z'.repeat(64),
        keySecret
      })
    ).toBe(false);
    expect(
      verifyRazorpaySignature({
        orderId,
        paymentId,
        signature: validSignature,
        keySecret: 'wrong_secret'
      })
    ).toBe(false);
    expect(
      verifyRazorpaySignature({
        orderId: 'order_other',
        paymentId,
        signature: validSignature,
        keySecret
      })
    ).toBe(false);
  });

  it('fetches a payment by id and rejects a mismatched gateway response', async () => {
    const payment = { id: 'pay_one', order_id: 'order_one', captured: true, status: 'captured',
      amount: 4500, amount_refunded: 0, currency: 'INR' };
    const fetchImpl = vi.fn(async () => Response.json(payment));
    const client = createHttpRazorpayClient({ keyId: 'local', keySecret: 'local', fetchImpl });
    await expect(client.fetchPayment('pay_one')).resolves.toEqual(payment);
    expect(fetchImpl).toHaveBeenCalledWith('https://api.razorpay.com/v1/payments/pay_one', expect.anything());
    await expect(client.fetchPayment('pay_two')).rejects.toMatchObject({ code: 'PAYMENT_GATEWAY_ERROR' });
  });

  it('creates orders via Razorpay HTTP API with Basic Auth and surfaces gateway errors cleanly', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'order_http_123',
          amount: 150000,
          currency: 'INR',
          receipt: 'sc_receipt_1',
          status: 'created'
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const client = createHttpRazorpayClient({
      keyId: 'rzp_test_key',
      keySecret: 'rzp_test_secret_do_not_leak',
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    const created = await client.createOrder({
      amountMinor: 150000,
      currency: 'INR',
      receipt: 'sc_receipt_1',
      notes: { eventId: 'evt-1', userId: 'usr-1' }
    });

    expect(created).toEqual({
      id: 'order_http_123',
      amount: 150000,
      currency: 'INR',
      receipt: 'sc_receipt_1',
      status: 'created'
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.razorpay.com/v1/orders');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(
      `Basic ${Buffer.from('rzp_test_key:rzp_test_secret_do_not_leak', 'utf8').toString('base64')}`
    );
    expect(JSON.parse(String(init.body))).toEqual({
      amount: 150000,
      currency: 'INR',
      receipt: 'sc_receipt_1',
      notes: { eventId: 'evt-1', userId: 'usr-1' }
    });

    const failFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { description: 'Bad auth rzp_test_secret_do_not_leak' } }), {
        status: 401
      })
    );
    const failClient = createHttpRazorpayClient({
      keyId: 'rzp_test_key',
      keySecret: 'rzp_test_secret_do_not_leak',
      fetchImpl: failFetch as unknown as typeof fetch
    });

    await expect(
      failClient.createOrder({
        amountMinor: 150000,
        currency: 'INR',
        receipt: 'sc_receipt_2'
      })
    ).rejects.toMatchObject({
      statusCode: 502,
      code: 'PAYMENT_GATEWAY_ERROR'
    });
  });
});
