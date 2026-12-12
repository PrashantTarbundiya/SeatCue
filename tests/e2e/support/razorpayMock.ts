import type { Page } from '@playwright/test';
import { API_URL } from './harness';

export interface RazorpayE2EMockOptions {
  prefillEmail?: string;
  paymentId?: string;
  signature?: string;
}

/**
 * Installs a deterministic browser `window.Razorpay` Checkout mock and fulfills
 * `/api/payments/razorpay/{config,order,verify}` against live `/api/events` and
 * `/api/events/:id/book` state so real seat-race and timing checks still fire.
 */
export async function installRazorpayE2EMock(
  page: Page,
  options: RazorpayE2EMockOptions = {}
): Promise<void> {
  const prefillEmail = options.prefillEmail ?? 'attendee@seatcue.local';
  const paymentId = options.paymentId ?? 'pay_e2e_mock_777';
  const signature = options.signature ?? 'sig_e2e_mock_888';

  await page.addInitScript(
    ({ mockPaymentId, mockSignature }) => {
      (window as unknown as { Razorpay?: unknown }).Razorpay = class MockRazorpay {
        private options: {
          order_id: string;
          handler: (res: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => void;
        };

        constructor(opts: {
          order_id: string;
          handler: (res: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => void;
        }) {
          this.options = opts;
        }

        on() {
          // Listener registration is a no-op for the happy-path E2E mock.
        }

        open() {
          queueMicrotask(() => {
            this.options.handler({
              razorpay_order_id: this.options.order_id,
              razorpay_payment_id: mockPaymentId,
              razorpay_signature: mockSignature
            });
          });
        }
      };
    },
    { mockPaymentId: paymentId, mockSignature: signature }
  );

  let orderSeq = 0;
  const ordersById = new Map<string, { eventId: string; tickets: number }>();

  await page.route('**/api/payments/razorpay/config', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ enabled: true, keyId: 'rzp_test_e2e_key' })
    });
  });

  await page.route('**/api/payments/razorpay/order', async (route) => {
    const payload = route.request().postDataJSON() as { eventId: string; tickets: number };
    const authHeader = route.request().headers().authorization ?? '';
    const eventsRes = await page.request.get(`${API_URL}/events`, {
      headers: { Authorization: authHeader }
    });
    const eventsJson = (await eventsRes.json()) as {
      events: Array<{
        id: string;
        startsAt: string;
        ticketPriceMinor: number;
        seatsAvailable: number;
        [key: string]: unknown;
      }>;
    };
    const target = eventsJson.events.find((e) => e.id === payload.eventId);

    if (!target) {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'EVENT_NOT_FOUND',
            message: 'Event not found.'
          }
        })
      });
      return;
    }

    if (new Date(target.startsAt).getTime() <= Date.now()) {
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'EVENT_STARTED',
            message: 'Tickets cannot be booked after the event has started.'
          }
        })
      });
      return;
    }

    if (target.seatsAvailable < payload.tickets) {
      const msg =
        target.seatsAvailable === 1
          ? 'Only 1 ticket remains.'
          : `Only ${target.seatsAvailable} tickets remain.`;
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'INSUFFICIENT_SEATS',
            message: msg
          }
        })
      });
      return;
    }

    orderSeq += 1;
    const orderId = orderSeq === 1 ? 'order_e2e_mock_555' : `order_e2e_mock_${554 + orderSeq}`;
    ordersById.set(orderId, { eventId: payload.eventId, tickets: payload.tickets });

    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        keyId: 'rzp_test_e2e_key',
        orderId,
        amountMinor: target.ticketPriceMinor * payload.tickets,
        currency: 'INR',
        event: target,
        tickets: payload.tickets,
        prefill: { email: prefillEmail }
      })
    });
  });

  await page.route('**/api/payments/razorpay/verify', async (route) => {
    const payload = route.request().postDataJSON() as {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
    };
    const order = ordersById.get(payload.razorpay_order_id);
    if (!order) {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'PAYMENT_ORDER_NOT_FOUND',
            message: 'Payment order not found.'
          }
        })
      });
      return;
    }

    const authHeader = route.request().headers().authorization ?? '';
    const bookRes = await page.request.post(`${API_URL}/events/${order.eventId}/book`, {
      headers: { Authorization: authHeader },
      data: { tickets: order.tickets }
    });
    const bookBody = await bookRes.text();
    if (!bookRes.ok()) {
      await route.fulfill({
        status: bookRes.status(),
        contentType: 'application/json',
        body: bookBody
      });
      return;
    }

    const bookJson = JSON.parse(bookBody) as {
      booking: unknown;
      seatsAvailable: number;
    };

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        booking: bookJson.booking,
        seatsAvailable: bookJson.seatsAvailable,
        payment: {
          orderId: payload.razorpay_order_id,
          paymentId: payload.razorpay_payment_id,
          status: 'paid'
        }
      })
    });
  });
}
