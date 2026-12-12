import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client.ts';
import type { RazorpayOrderResponse, RazorpayVerifyResponse } from '../../types/api.ts';
import {
  RAZORPAY_CHECKOUT_SCRIPT_URL,
  isRazorpayUnconfiguredError,
  loadRazorpayCheckout,
  runRazorpayCheckout,
  type RazorpayCheckoutOptions,
  type RazorpayConstructor,
  type RazorpayFailureResponse
} from '../razorpay.ts';

describe('loadRazorpayCheckout', () => {
  afterEach(() => {
    delete window.Razorpay;
    document
      .querySelectorAll(`script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`)
      .forEach((node) => node.remove());
  });

  it('returns existing window.Razorpay immediately without appending a script', async () => {
    const mockCtor = function MockRazorpay() {} as unknown as RazorpayConstructor;
    window.Razorpay = mockCtor;

    const loaded = await loadRazorpayCheckout();
    expect(loaded).toBe(mockCtor);
    expect(document.querySelector(`script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`)).toBeNull();
  });

  it('appends the Razorpay script dynamically and resolves on load or rejects cleanly on error', async () => {
    const loadPromise = loadRazorpayCheckout();
    const script = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`
    );
    expect(script).not.toBeNull();

    const mockCtor = function DynamicRazorpay() {} as unknown as RazorpayConstructor;
    window.Razorpay = mockCtor;
    script!.dispatchEvent(new Event('load'));

    await expect(loadPromise).resolves.toBe(mockCtor);

    delete window.Razorpay;
    script!.remove();

    const failPromise = loadRazorpayCheckout();
    const retryScript = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`
    );
    expect(retryScript).not.toBeNull();
    retryScript!.dispatchEvent(new Event('error'));

    await expect(failPromise).rejects.toThrow(/unable to load razorpay checkout/i);
  });
});

describe('runRazorpayCheckout & isRazorpayUnconfiguredError', () => {
  afterEach(() => {
    delete window.Razorpay;
    vi.restoreAllMocks();
  });

  const sampleOrder: RazorpayOrderResponse = {
    keyId: 'rzp_test_1',
    orderId: 'order_1',
    amountMinor: 150000,
    currency: 'INR',
    event: {
      id: 'evt-1',
      code: 'MQ-1',
      name: 'Midnight Quartet',
      venue: 'Harbour Hall',
      category: 'concert',
      startsAt: '2099-12-20T14:00:00.000Z',
      ticketPriceMinor: 75000,
      capacity: 10,
      seatsAvailable: 5
    },
    tickets: 2,
    prefill: { email: 'asha@seatcue.local' }
  };

  const sampleVerify: RazorpayVerifyResponse = {
    booking: {
      id: 'b-1',
      userId: 'u-1',
      eventId: 'evt-1',
      tickets: 2,
      unitPriceMinor: 75000,
      totalPriceMinor: 150000,
      bookedAt: '2026-12-12T12:00:00.000Z',
      status: 'confirmed',
      cancelledAt: null,
      event: {
        id: 'evt-1',
        code: 'MQ-1',
        name: 'Midnight Quartet',
        venue: 'Harbour Hall',
        startsAt: '2099-12-20T14:00:00.000Z'
      }
    },
    seatsAvailable: 3,
    payment: {
      orderId: 'order_1',
      paymentId: 'pay_1',
      status: 'paid'
    }
  };

  it('recognizes 503 and PAYMENT_GATEWAY_NOT_CONFIGURED errors', () => {
    expect(
      isRazorpayUnconfiguredError(
        new ApiError(503, { code: 'PAYMENT_GATEWAY_NOT_CONFIGURED', message: 'Not configured' })
      )
    ).toBe(true);
    expect(
      isRazorpayUnconfiguredError(
        new ApiError(409, { code: 'INSUFFICIENT_SEATS', message: 'Only 1 ticket remains.' })
      )
    ).toBe(false);
  });

  it('orchestrates order -> open -> handler -> verify -> idle steps', async () => {
    let capturedOptions: RazorpayCheckoutOptions | null = null;
    window.Razorpay = vi.fn(function (this: unknown, options: RazorpayCheckoutOptions) {
      capturedOptions = options;
      return { open: vi.fn(), on: vi.fn() };
    }) as unknown as RazorpayConstructor;

    const steps: string[] = [];
    const onSuccess = vi.fn();
    const onDismiss = vi.fn();
    const onPaymentFailed = vi.fn();
    const onError = vi.fn();

    await runRazorpayCheckout({
      api: {
        createRazorpayOrder: vi.fn().mockResolvedValue(sampleOrder),
        verifyRazorpayPayment: vi.fn().mockResolvedValue(sampleVerify)
      },
      eventId: 'evt-1',
      tickets: 2,
      userEmail: 'asha@seatcue.local',
      onStepChange: (step) => steps.push(step),
      onSuccess,
      onDismiss,
      onPaymentFailed,
      onError
    });

    expect(steps).toEqual(['creating_order', 'checkout_open']);
    await capturedOptions!.handler({
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'sig_1'
    });

    expect(steps).toEqual(['creating_order', 'checkout_open', 'verifying', 'idle']);
    expect(onSuccess).toHaveBeenCalledWith(sampleVerify);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(onPaymentFailed).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('handles modal.ondismiss and payment.failed cleanly', async () => {
    let capturedOptions: RazorpayCheckoutOptions | null = null;
    let failedCb: ((res: RazorpayFailureResponse) => void) | null = null;
    window.Razorpay = vi.fn(function (this: unknown, options: RazorpayCheckoutOptions) {
      capturedOptions = options;
      return {
        open: vi.fn(),
        on: vi.fn((evt: string, cb: (res: RazorpayFailureResponse) => void) => {
          if (evt === 'payment.failed') failedCb = cb;
        })
      };
    }) as unknown as RazorpayConstructor;

    const onDismiss = vi.fn();
    const onPaymentFailed = vi.fn();
    const api = {
      createRazorpayOrder: vi.fn().mockResolvedValue(sampleOrder),
      verifyRazorpayPayment: vi.fn()
    };

    await runRazorpayCheckout({
      api,
      eventId: 'evt-1',
      tickets: 2,
      onSuccess: vi.fn(),
      onDismiss,
      onPaymentFailed,
      onError: vi.fn()
    });
    capturedOptions!.modal?.ondismiss?.();
    expect(onDismiss).toHaveBeenCalledTimes(1);

    await runRazorpayCheckout({
      api,
      eventId: 'evt-1',
      tickets: 2,
      onSuccess: vi.fn(),
      onDismiss,
      onPaymentFailed,
      onError: vi.fn()
    });
    failedCb!({ error: { description: 'Declined' } });
    expect(onPaymentFailed).toHaveBeenCalledWith('Declined');
  });
});
