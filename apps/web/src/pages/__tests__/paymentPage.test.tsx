import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from '../../App.tsx';
import { AuthProvider, useAuth } from '../../auth/AuthContext.tsx';
import { Layout } from '../../components/Layout.tsx';
import type {
  RazorpayCheckoutOptions,
  RazorpayConstructor,
  RazorpayFailureResponse
} from '../../lib/razorpay.ts';
import type { BookingItem, EventItem, User } from '../../types/api.ts';
import { EventsPage } from '../EventsPage.tsx';
import { PaymentPage } from '../PaymentPage.tsx';

const attendeeUser: User = { id: 'u-1', email: 'asha@seatcue.local', role: 'user' };

function makeEvent(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    code: 'MQ-01',
    name: 'Midnight Quartet',
    venue: 'Harbour Hall',
    category: 'concert',
    startsAt: '2099-12-20T14:00:00.000Z',
    ticketPriceMinor: 75000,
    capacity: 10,
    seatsAvailable: 4,
    ...overrides
  };
}

function makeBooking(event: EventItem, overrides: Partial<BookingItem> = {}): BookingItem {
  return {
    id: '11111111-2222-4333-8444-555555555555',
    userId: attendeeUser.id,
    eventId: event.id,
    tickets: 2,
    unitPriceMinor: event.ticketPriceMinor,
    totalPriceMinor: event.ticketPriceMinor * 2,
    bookedAt: '2026-12-12T12:00:00.000Z',
    status: 'confirmed',
    cancelledAt: null,
    event: {
      id: event.id,
      code: event.code,
      name: event.name,
      venue: event.venue,
      startsAt: event.startsAt
    },
    ...overrides
  };
}

function CacheProbe() {
  const { cachedEvents, cachedBookings } = useAuth();
  return (
    <div data-testid="cache-probe">
      <span data-testid="cached-seats">
        {cachedEvents?.[0]?.seatsAvailable ?? 'none'}
      </span>
      <span data-testid="cached-bookings-count">
        {cachedBookings ? cachedBookings.length : 'null'}
      </span>
    </div>
  );
}

function renderPaymentRoute(options: { initialEntry?: string; fetchFn: typeof fetch }) {
  return render(
    <MemoryRouter initialEntries={[options.initialEntry ?? '/payment']}>
      <AuthProvider
        initialSession={{ user: attendeeUser, accessToken: 'tok-123' }}
        fetchFn={options.fetchFn}
      >
        <Layout>
          <CacheProbe />
          <Routes>
            <Route path="/payment" element={<PaymentPage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/bookings" element={<h1>My Bookings</h1>} />
            <Route path="/login" element={<h1>Sign in</h1>} />
          </Routes>
        </Layout>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('PaymentPage and Razorpay Checkout integration', () => {
  afterEach(() => {
    delete window.Razorpay;
    vi.restoreAllMocks();
  });

  it('keeps the missing-event notice when falling back to another event', async () => {
    renderPaymentRoute({
      initialEntry: '/payment?eventId=missing',
      fetchFn: async input => String(input).endsWith('/config')
        ? Response.json({ enabled: false, keyId: null })
        : Response.json({ events: [makeEvent({ ticketPriceMinor: 0 })] })
    });
    await screen.findByRole('button', { name: /confirm free booking/i });
    expect(screen.getByText(/requested event is no longer/i)).toBeVisible();
  });

  it.each(['/payment', '/events'])('books priced tickets on %s when the API explicitly offers reservations', async (route) => {
    const user = userEvent.setup();
    const event = makeEvent();
    const submitted: unknown[] = [];
    renderPaymentRoute({
      initialEntry: route,
      fetchFn: async (input, init) => {
        const url = String(input);
        if (url.split('?')[0]!.endsWith('/events')) return Response.json({ events: [event] });
        if (url.endsWith('/razorpay/config')) {
          return Response.json({ enabled: false, keyId: null, reservationOnly: true });
        }
        if (url.endsWith(`/events/${event.id}/book`)) {
          submitted.push(JSON.parse(String(init?.body)));
          return Response.json({ booking: makeBooking(event), seatsAvailable: 2 }, { status: 201 });
        }
        throw new Error(`Unexpected request: ${url}`);
      }
    });
    if (route === '/events') await user.click(await screen.findByRole('button', { name: 'Book tickets' }));
    await screen.findByText(/no online payment will be taken/i);
    await user.click(screen.getByRole('button', { name: 'Add one ticket' }));
    await user.click(screen.getByRole('button', { name: 'Confirm reservation' }));
    expect(await screen.findByText(makeBooking(event).id)).toBeVisible();
    expect(submitted).toEqual([{ tickets: 2 }]);
    expect(screen.queryByText('Total paid')).toBeNull();
  });

  it('requires authentication on /payment route', () => {
    render(
      <MemoryRouter initialEntries={['/payment?eventId=evt-1']}>
        <AppShell fetchFn={async () => Response.json({ events: [] })} />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { level: 1, name: /sign in/i })).toBeInTheDocument();
  });

  it('shows unconfigured gateway banner and disables pay button when config is disabled', async () => {
    const user = userEvent.setup();
    const paidEvent = makeEvent();

    let orderCalls = 0;
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events')) {
        return Promise.resolve(Response.json({ events: [paidEvent] }));
      }
      if (url.endsWith('/payments/razorpay/config')) {
        return Promise.resolve(Response.json({ enabled: false, keyId: null }));
      }
      if (url.endsWith('/payments/razorpay/order')) {
        orderCalls += 1;
        return Promise.resolve(
          Response.json(
            {
              error: {
                code: 'PAYMENT_GATEWAY_NOT_CONFIGURED',
                message: 'Razorpay gateway is not configured.'
              }
            },
            { status: 503 }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderPaymentRoute({
      initialEntry: `/payment?eventId=${paidEvent.id}`,
      fetchFn: fetchMock
    });

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      /Online payments are unavailable right now/i
    );

    const payButton = screen.getByRole('button', { name: /pay .* with razorpay/i });
    expect(payButton).toBeDisabled();
    await user.click(payButton);
    expect(orderCalls).toBe(0);
    expect(screen.queryByText(/RAZORPAY_KEY_SECRET/)).not.toBeInTheDocument();
    const less = screen.getByRole('button', { name: 'Remove one ticket' });
    const more = screen.getByRole('button', { name: 'Add one ticket' });
    expect(less).toBeDisabled();
    for (let i = 1; i < paidEvent.seatsAvailable; i++) await user.click(more);
    expect(more).toBeDisabled();
    expect(screen.getByRole('spinbutton')).toHaveValue(4);
    expect(screen.getByText('₹3,000.00')).toBeInTheDocument();
    await user.click(less);
    expect(screen.getByRole('spinbutton')).toHaveValue(3);
    expect(orderCalls).toBe(0);
  });

  it('disables pay button and shows unconfigured banner when order returns 503 PAYMENT_GATEWAY_NOT_CONFIGURED', async () => {
    const user = userEvent.setup();
    const paidEvent = makeEvent();

    const fetch503Mock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events')) {
        return Promise.resolve(Response.json({ events: [paidEvent] }));
      }
      if (url.endsWith('/payments/razorpay/config')) {
        return Promise.resolve(Response.json({ enabled: true, keyId: 'rzp_test_123' }));
      }
      if (url.endsWith('/payments/razorpay/order')) {
        return Promise.resolve(
          Response.json(
            {
              error: {
                code: 'PAYMENT_GATEWAY_NOT_CONFIGURED',
                message: 'Razorpay gateway is not configured.'
              }
            },
            { status: 503 }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderPaymentRoute({
      initialEntry: `/payment?eventId=${paidEvent.id}`,
      fetchFn: fetch503Mock
    });

    const activeButton = await screen.findByRole('button', { name: /pay .* with razorpay/i });
    expect(activeButton).toBeEnabled();
    await user.click(activeButton);

    await waitFor(() => {
      expect(activeButton).toBeDisabled();
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Online payments are unavailable right now/i
    );
  });

  it('offers Confirm free booking for zero-price events and calls api.bookEvent', async () => {
    const user = userEvent.setup();
    const freeEvent = makeEvent({
      id: '00000000-0000-4000-8000-000000000009',
      code: 'FREE-01',
      name: 'Open Air Ensemble',
      ticketPriceMinor: 0,
      seatsAvailable: 6
    });
    const booking = makeBooking(freeEvent, {
      id: 'free-booking-1',
      tickets: 2,
      unitPriceMinor: 0,
      totalPriceMinor: 0
    });

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events')) {
        return Promise.resolve(Response.json({ events: [freeEvent] }));
      }
      if (url.endsWith('/payments/razorpay/config')) {
        return Promise.resolve(Response.json({ enabled: false, keyId: null }));
      }
      if (url.endsWith(`/events/${freeEvent.id}/book`)) {
        return Promise.resolve(
          Response.json({ booking, seatsAvailable: 4 }, { status: 201 })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderPaymentRoute({
      initialEntry: `/payment?eventId=${freeEvent.id}&tickets=2`,
      fetchFn: fetchMock
    });

    const confirmFreeBtn = await screen.findByRole('button', { name: /confirm free booking/i });
    expect(confirmFreeBtn).toBeEnabled();
    await user.click(confirmFreeBtn);

    await waitFor(() => {
      expect(screen.getByText('free-booking-1')).toBeInTheDocument();
    });
    expect(screen.getByText(/reserved 2 tickets for open air ensemble\./i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view my bookings/i })).toHaveAttribute(
      'href',
      '/bookings'
    );
  });

  it('creates Razorpay order, opens Checkout, verifies signature, updates caches, and renders receipt', async () => {
    const user = userEvent.setup();
    const paidEvent = makeEvent({ ticketPriceMinor: 75000, seatsAvailable: 4 });
    const booking = makeBooking(paidEvent, {
      id: 'booking-rzp-001',
      tickets: 2,
      unitPriceMinor: 75000,
      totalPriceMinor: 150000
    });

    let capturedOptions: RazorpayCheckoutOptions | null = null;
    const openMock = vi.fn();

    const MockRazorpay = vi.fn(function (this: unknown, options: RazorpayCheckoutOptions) {
      capturedOptions = options;
      return {
        open: openMock,
        on: vi.fn()
      };
    }) as unknown as RazorpayConstructor;
    window.Razorpay = MockRazorpay;

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events')) {
        return Promise.resolve(Response.json({ events: [paidEvent] }));
      }
      if (url.endsWith('/payments/razorpay/config')) {
        return Promise.resolve(Response.json({ enabled: true, keyId: 'rzp_test_key' }));
      }
      if (url.endsWith('/payments/razorpay/order')) {
        return Promise.resolve(
          Response.json(
            {
              keyId: 'rzp_test_key',
              orderId: 'order_rzp_999',
              amountMinor: 150000,
              currency: 'INR',
              event: paidEvent,
              tickets: 2,
              prefill: { email: attendeeUser.email }
            },
            { status: 201 }
          )
        );
      }
      if (url.endsWith('/payments/razorpay/verify')) {
        return Promise.resolve(
          Response.json({
            booking,
            seatsAvailable: 2,
            payment: {
              orderId: 'order_rzp_999',
              paymentId: 'pay_rzp_888',
              status: 'paid'
            }
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderPaymentRoute({
      initialEntry: `/payment?eventId=${paidEvent.id}&tickets=2`,
      fetchFn: fetchMock
    });

    const payButton = await screen.findByRole('button', { name: /pay .*1,500\.00 with razorpay/i });
    await user.click(payButton);

    await waitFor(() => {
      expect(openMock).toHaveBeenCalledTimes(1);
    });

    expect(capturedOptions).not.toBeNull();
    expect(capturedOptions!.key).toBe('rzp_test_key');
    expect(capturedOptions!.amount).toBe(150000);
    expect(capturedOptions!.order_id).toBe('order_rzp_999');
    expect(capturedOptions!.prefill?.email).toBe(attendeeUser.email);

    await act(async () => {
      await capturedOptions!.handler({
        razorpay_order_id: 'order_rzp_999',
        razorpay_payment_id: 'pay_rzp_888',
        razorpay_signature: 'sig_valid_abc'
      });
    });

    await waitFor(() => {
      expect(screen.getByText('booking-rzp-001')).toBeInTheDocument();
    });

    expect(screen.getByText('pay_rzp_888')).toBeInTheDocument();
    expect(screen.getByText('order_rzp_999')).toBeInTheDocument();
    expect(screen.getByTestId('cached-seats')).toHaveTextContent('2');

    const writeTextSpy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await user.click(screen.getByRole('button', { name: /copy reference/i }));
    expect(writeTextSpy).toHaveBeenCalledWith('booking-rzp-001');
    expect(screen.getByRole('button', { name: /copied reference/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view my bookings/i })).toHaveAttribute('href', '/bookings');
    expect(screen.getByRole('link', { name: /browse events/i })).toHaveAttribute('href', '/events');
  });

  it('handles modal.ondismiss and payment.failed cleanly without creating a booking', async () => {
    const user = userEvent.setup();
    const paidEvent = makeEvent({ ticketPriceMinor: 50000, seatsAvailable: 5 });

    let capturedOptions: RazorpayCheckoutOptions | null = null;
    let failedCallback: ((res: RazorpayFailureResponse) => void) | null = null;

    window.Razorpay = vi.fn(function (this: unknown, options: RazorpayCheckoutOptions) {
      capturedOptions = options;
      return {
        open: vi.fn(),
        on: vi.fn((evt: string, cb: (res: RazorpayFailureResponse) => void) => {
          if (evt === 'payment.failed') {
            failedCallback = cb;
          }
        })
      };
    }) as unknown as RazorpayConstructor;

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events')) {
        return Promise.resolve(Response.json({ events: [paidEvent] }));
      }
      if (url.endsWith('/payments/razorpay/config')) {
        return Promise.resolve(Response.json({ enabled: true, keyId: 'rzp_test_key' }));
      }
      if (url.endsWith('/payments/razorpay/order')) {
        return Promise.resolve(
          Response.json(
            {
              keyId: 'rzp_test_key',
              orderId: 'order_dismiss_1',
              amountMinor: 50000,
              currency: 'INR',
              event: paidEvent,
              tickets: 1,
              prefill: { email: attendeeUser.email }
            },
            { status: 201 }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderPaymentRoute({
      initialEntry: `/payment?eventId=${paidEvent.id}`,
      fetchFn: fetchMock
    });

    const payButton = await screen.findByRole('button', { name: /pay .*500\.00 with razorpay/i });
    await user.click(payButton);

    await waitFor(() => {
      expect(capturedOptions).not.toBeNull();
    });

    act(() => {
      capturedOptions!.modal?.ondismiss?.();
    });

    await waitFor(() => {
      expect(
        screen.getByText(/payment window was closed before completion/i)
      ).toBeInTheDocument();
    });
    expect(payButton).toBeEnabled();

    const dismissed = capturedOptions!;
    await user.click(payButton);
    await waitFor(() => {
      expect(capturedOptions).not.toBe(dismissed);
      expect(failedCallback).not.toBeNull();
    });

    await act(async () => {
      await dismissed.handler({ razorpay_order_id: 'order_dismiss_1',
        razorpay_payment_id: 'pay_stale', razorpay_signature: 'stale' });
    });
    expect(payButton).toBeDisabled();
    act(() => {
      failedCallback!({
        error: { description: 'Card authorization declined by issuer.' }
      });
    });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Card authorization declined by issuer.'
      );
    });
    expect(payButton).toBeEnabled();
  });

  it('handles failed signature verification and INSUFFICIENT_SEATS cleanly', async () => {
    const user = userEvent.setup();
    const paidEvent = makeEvent({ ticketPriceMinor: 50000, seatsAvailable: 5 });

    let capturedOptions: RazorpayCheckoutOptions | null = null;
    let verifyMode: 'invalid_sig' | 'insufficient_seats' = 'invalid_sig';

    window.Razorpay = vi.fn(function (this: unknown, options: RazorpayCheckoutOptions) {
      capturedOptions = options;
      return {
        open: vi.fn(),
        on: vi.fn()
      };
    }) as unknown as RazorpayConstructor;

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events')) {
        return Promise.resolve(Response.json({ events: [paidEvent] }));
      }
      if (url.endsWith('/payments/razorpay/config')) {
        return Promise.resolve(Response.json({ enabled: true, keyId: 'rzp_test_key' }));
      }
      if (url.endsWith('/payments/razorpay/order')) {
        return Promise.resolve(
          Response.json(
            {
              keyId: 'rzp_test_key',
              orderId: 'order_fail_1',
              amountMinor: 50000,
              currency: 'INR',
              event: paidEvent,
              tickets: 1,
              prefill: { email: attendeeUser.email }
            },
            { status: 201 }
          )
        );
      }
      if (url.endsWith('/payments/razorpay/verify')) {
        if (verifyMode === 'invalid_sig') {
          return Promise.resolve(
            Response.json(
              {
                error: {
                  code: 'INVALID_PAYMENT_SIGNATURE',
                  message: 'Razorpay payment signature verification failed.'
                }
              },
              { status: 400 }
            )
          );
        }
        return Promise.resolve(
          Response.json(
            {
              error: {
                code: 'INSUFFICIENT_SEATS',
                message: 'Only 0 seats remain for this event.'
              }
            },
            { status: 409 }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderPaymentRoute({
      initialEntry: `/payment?eventId=${paidEvent.id}`,
      fetchFn: fetchMock
    });

    const payButton = await screen.findByRole('button', { name: /pay .*500\.00 with razorpay/i });
    await user.click(payButton);

    await waitFor(() => {
      expect(capturedOptions).not.toBeNull();
    });

    await act(async () => {
      await capturedOptions!.handler({
        razorpay_order_id: 'order_fail_1',
        razorpay_payment_id: 'pay_bad_sig',
        razorpay_signature: 'bad_sig'
      });
    });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Razorpay payment signature verification failed.'
      );
    });

    verifyMode = 'insufficient_seats';
    await user.click(payButton);
    await waitFor(() => {
      expect(capturedOptions).not.toBeNull();
    });

    await act(async () => {
      await capturedOptions!.handler({
        razorpay_order_id: 'order_fail_1',
        razorpay_payment_id: 'pay_race',
        razorpay_signature: 'valid_sig'
      });
    });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Only 0 seats remain for this event.');
    });
  });

  it('triggers Razorpay directly from Book tickets in BookingDialog without extra EventCard or dialog links, and handles dismiss/fail/unconfigured states', async () => {
    const user = userEvent.setup();
    const paidEvent = makeEvent({ ticketPriceMinor: 75000, seatsAvailable: 3 });
    const freeEvent = makeEvent({
      id: '00000000-0000-4000-8000-000000000002',
      code: 'FR-01',
      name: 'Free Concert',
      ticketPriceMinor: 0,
      seatsAvailable: 5
    });
    const booking = makeBooking(paidEvent, {
      id: 'booking-dialog-rzp-1',
      tickets: 2,
      unitPriceMinor: 75000,
      totalPriceMinor: 150000
    });

    let capturedOptions: RazorpayCheckoutOptions | null = null;
    let failedCb: ((res: RazorpayFailureResponse) => void) | null = null;
    let configEnabled = true;

    window.Razorpay = vi.fn(function (this: unknown, options: RazorpayCheckoutOptions) {
      capturedOptions = options;
      return {
        open: vi.fn(),
        on: vi.fn((evt: string, cb: (res: RazorpayFailureResponse) => void) => {
          if (evt === 'payment.failed') {
            failedCb = cb;
          }
        })
      };
    }) as unknown as RazorpayConstructor;

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events')) {
        return Promise.resolve(Response.json({ events: [paidEvent, freeEvent] }));
      }
      if (url.endsWith('/payments/razorpay/config')) {
        return Promise.resolve(
          Response.json(
            configEnabled
              ? { enabled: true, keyId: 'rzp_test_key' }
              : { enabled: false, keyId: null }
          )
        );
      }
      if (url.endsWith('/payments/razorpay/order')) {
        return Promise.resolve(
          Response.json(
            {
              keyId: 'rzp_test_key',
              orderId: 'order_dialog_1',
              amountMinor: 150000,
              currency: 'INR',
              event: paidEvent,
              tickets: 2,
              prefill: { email: attendeeUser.email }
            },
            { status: 201 }
          )
        );
      }
      if (url.endsWith('/payments/razorpay/verify')) {
        return Promise.resolve(
          Response.json({
            booking,
            seatsAvailable: 1,
            payment: {
              orderId: 'order_dialog_1',
              paymentId: 'pay_dialog_1',
              status: 'paid'
            }
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderPaymentRoute({
      initialEntry: '/events',
      fetchFn: fetchMock
    });

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    const paidCard = screen.getByText('Midnight Quartet').closest('article')!;
    expect(within(paidCard).queryByRole('link', { name: 'Pay with Razorpay' })).toBeNull();
    const freeCard = screen.getByText('Free Concert').closest('article')!;
    expect(within(freeCard).queryByRole('link', { name: 'Pay with Razorpay' })).toBeNull();

    // Unconfigured gateway shows warning banner and disables submit cleanly
    configEnabled = false;
    await user.click(within(paidCard).getByRole('button', { name: 'Book tickets' }));
    let dialog = screen.getByRole('dialog');
    await waitFor(() => {
      expect(within(dialog).getByRole('alert')).toHaveTextContent(
        /Online payments are unavailable right now/i
      );
    });
    expect(within(dialog).getByRole('button', { name: /pay .* with razorpay/i })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    // Re-open with Razorpay enabled
    configEnabled = true;
    await user.click(within(paidCard).getByRole('button', { name: 'Book tickets' }));
    dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('link', { name: 'Pay on Razorpay page' })).toBeNull();

    const qtyInput = within(dialog).getByLabelText(/ticket quantity/i);
    await user.click(within(dialog).getByRole('button', { name: 'Add one ticket' }));
    expect(qtyInput).toHaveValue(2);
    await user.clear(qtyInput);
    await user.type(qtyInput, '2');

    const payBtn = within(dialog).getByRole('button', { name: /pay .*1,500\.00 with razorpay/i });
    await waitFor(() => {
      expect(payBtn).toBeEnabled();
    });

    // 1) Dismiss checkout modal -> info notice & retryable; focus trap suspended while open
    await user.click(payBtn);
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: /waiting for razorpay/i })).toBeDisabled();
    });
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    act(() => {
      capturedOptions!.modal?.ondismiss?.();
    });
    await waitFor(() => {
      expect(within(dialog).getByText(/payment window was closed before completion/i)).toBeInTheDocument();
    });
    expect(payBtn).toBeEnabled();

    // 2) payment.failed -> error banner & retryable
    await user.click(payBtn);
    await waitFor(() => {
      expect(failedCb).not.toBeNull();
    });
    act(() => {
      failedCb!({ error: { description: 'UPI authorization failed.' } });
    });
    await waitFor(() => {
      expect(within(dialog).getByRole('alert')).toHaveTextContent('UPI authorization failed.');
    });
    expect(payBtn).toBeEnabled();

    // 3) Success -> Booking confirmed receipt with Razorpay IDs
    await user.click(payBtn);
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: /waiting for razorpay/i })).toBeDisabled();
    });
    await act(async () => {
      await capturedOptions!.handler({
        razorpay_order_id: 'order_dialog_1',
        razorpay_payment_id: 'pay_dialog_1',
        razorpay_signature: 'sig_dialog_1'
      });
    });

    await waitFor(() => {
      expect(within(dialog).getByText('Booking confirmed')).toBeInTheDocument();
    });
    expect(within(dialog).getByText('booking-dialog-rzp-1')).toBeInTheDocument();
    expect(within(dialog).getByText('pay_dialog_1')).toBeInTheDocument();
    expect(within(dialog).getByText('order_dialog_1')).toBeInTheDocument();
  });
});
