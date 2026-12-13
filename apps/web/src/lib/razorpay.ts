import { ApiError, type ApiClient } from '../api/client.ts';
import type { RazorpayConfigResponse, RazorpayVerifyResponse } from '../types/api.ts';
import { formatInrFromMinor } from './money.ts';

export function isReservationOnly(config: RazorpayConfigResponse | null): boolean {
  return config?.reservationOnly === true && config.enabled === false && config.keyId === null;
}

export const RAZORPAY_CHECKOUT_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';

export interface RazorpayHandlerSuccess {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface RazorpayFailureResponse {
  error?: {
    code?: string;
    description?: string;
    source?: string;
    step?: string;
    reason?: string;
    metadata?: {
      order_id?: string;
      payment_id?: string;
    };
  };
}

export interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description?: string;
  order_id: string;
  prefill?: {
    email?: string;
    name?: string;
    contact?: string;
  };
  notes?: Record<string, string>;
  theme?: {
    color?: string;
  };
  retry?: { enabled: boolean };
  modal?: {
    ondismiss?: () => void;
    escape?: boolean;
    confirm_close?: boolean;
  };
  handler: (response: RazorpayHandlerSuccess) => void | Promise<void>;
}

export interface RazorpayInstance {
  open(): void;
  close?(): void;
  on(event: 'payment.failed', callback: (response: RazorpayFailureResponse) => void): void;
}

export type RazorpayConstructor = new (options: RazorpayCheckoutOptions) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

let pendingSdkLoad: Promise<RazorpayConstructor> | null = null;

/**
 * Loads Razorpay Checkout SDK, preferring any pre-injected window.Razorpay
 * instance (used in deterministic tests) before appending the official script tag.
 */
export function loadRazorpayCheckout(): Promise<RazorpayConstructor> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Razorpay Checkout is only available in a browser environment.'));
  }

  if (typeof window.Razorpay === 'function') {
    return Promise.resolve(window.Razorpay);
  }

  if (pendingSdkLoad) {
    return pendingSdkLoad;
  }

  pendingSdkLoad = new Promise<RazorpayConstructor>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`
    );

    const script = existingScript ?? document.createElement('script');
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      pendingSdkLoad = null;
      if (!existingScript && script.parentNode) {
        script.parentNode.removeChild(script);
      }
      reject(new Error(message));
    };

    const onLoad = () => {
      if (settled) return;
      if (typeof window.Razorpay === 'function') {
        settled = true;
        cleanup();
        pendingSdkLoad = null;
        resolve(window.Razorpay);
      } else {
        fail('Razorpay Checkout script loaded, but the checkout constructor was unavailable.');
      }
    };

    const onError = () => {
      fail('Unable to load Razorpay Checkout. Check your network connection or content blocker and try again.');
    };

    const timer = setTimeout(() => fail('Checkout took too long to load. Please retry.'), 15000);
    script.addEventListener('load', onLoad);
    script.addEventListener('error', onError);

    if (!existingScript) {
      script.src = RAZORPAY_CHECKOUT_SCRIPT_URL;
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return pendingSdkLoad;
}

/**
 * Reads the Ink theme accent token at runtime without hardcoding hex colors.
 */
export function getRazorpayThemeColor(): string | undefined {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return undefined;
  }
  const color = globalThis
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--color-accent')
    .trim();
  return color.length > 0 ? color : undefined;
}

export type RazorpayCheckoutStep = 'creating_order' | 'checkout_open' | 'verifying';

export interface RunRazorpayCheckoutParams {
  api: Pick<ApiClient, 'createRazorpayOrder' | 'verifyRazorpayPayment'>;
  eventId: string;
  tickets: number;
  userEmail?: string;
  isActive?: () => boolean;
  onStepChange?: (step: RazorpayCheckoutStep | 'idle') => void;
  onAnnounce?: (message: string) => void;
  onSuccess: (verified: RazorpayVerifyResponse) => void;
  onDismiss: () => void;
  onPaymentFailed: (reason: string) => void;
  onError: (err: unknown) => void;
}

export function isRazorpayUnconfiguredError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.code === 'PAYMENT_GATEWAY_NOT_CONFIGURED' || err.status === 503)
  );
}

/**
 * Shared Razorpay Checkout orchestrator: creates a server order, loads the
 * Checkout SDK, opens the modal, and verifies the payment signature on success.
 */
export async function runRazorpayCheckout({
  api,
  eventId,
  tickets,
  userEmail,
  isActive = () => true,
  onStepChange,
  onAnnounce,
  onSuccess,
  onDismiss,
  onPaymentFailed,
  onError
}: RunRazorpayCheckoutParams): Promise<void> {
  onStepChange?.('creating_order');

  try {
    const order = await api.createRazorpayOrder(eventId, tickets);
    if (!isActive()) {
      return;
    }

    const RazorpayCtor = await loadRazorpayCheckout();
    if (!isActive()) {
      return;
    }

    let settled = false;
    const claimOutcome = () => {
      if (settled || !isActive()) return false;
      settled = true;
      return true;
    };
    const themeColor = getRazorpayThemeColor();

    onStepChange?.('checkout_open');
    onAnnounce?.(`Opening Razorpay Checkout for ${formatInrFromMinor(order.amountMinor)}.`);

    const rzp = new RazorpayCtor({
      key: order.keyId,
      amount: order.amountMinor,
      currency: order.currency,
      name: 'SeatCue',
      description: `${order.event.name} (${order.tickets} ${order.tickets === 1 ? 'ticket' : 'tickets'})`,
      order_id: order.orderId,
      prefill: {
        email: order.prefill?.email || userEmail || ''
      },
      ...(themeColor ? { theme: { color: themeColor } } : {}),
      retry: { enabled: false },
      modal: {
        ondismiss: () => {
          if (!claimOutcome()) return;
          onStepChange?.('idle');
          onDismiss();
        }
      },
      handler: async (res) => {
        if (!claimOutcome()) return;
        onStepChange?.('verifying');
        onAnnounce?.('Verifying payment signature with SeatCue.');

        try {
          const verified = await api.verifyRazorpayPayment({
            razorpay_order_id: res.razorpay_order_id,
            razorpay_payment_id: res.razorpay_payment_id,
            razorpay_signature: res.razorpay_signature
          });
          if (!isActive()) {
            return;
          }
          onSuccess(verified);
        } catch (verifyErr) {
          if (!isActive()) {
            return;
          }
          onError(verifyErr);
        } finally {
          if (isActive()) {
            onStepChange?.('idle');
          }
        }
      }
    });

    rzp.on('payment.failed', (failure) => {
      if (!claimOutcome()) return;
      onStepChange?.('idle');
      const reason =
        failure?.error?.description ||
        failure?.error?.reason ||
        'Payment failed in Razorpay Checkout. You can review details and try again.';
      onPaymentFailed(reason);
    });

    rzp.open();
  } catch (err) {
    if (!isActive()) {
      return;
    }
    onStepChange?.('idle');
    onError(err);
  }
}
