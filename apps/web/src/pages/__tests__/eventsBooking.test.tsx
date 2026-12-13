import { StrictMode } from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from '../../auth/AuthContext.tsx';
import { Layout } from '../../components/Layout.tsx';
import type { RazorpayCheckoutOptions, RazorpayConstructor } from '../../lib/razorpay.ts';
import { EventsPage } from '../EventsPage.tsx';
import type { EventItem, User } from '../../types/api.ts';

function LocationEcho() {
  const loc = useLocation();
  return <div data-testid="location-search">{loc.search}</div>;
}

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
    seatsAvailable: 3,
    ...overrides
  };
}

function renderEventsPage(options: { initialEntry?: string; fetchFn: typeof fetch; strict?: boolean }) {
  const tree = (
    <MemoryRouter initialEntries={[options.initialEntry ?? '/events']}>
      <AuthProvider
        initialSession={{ user: attendeeUser, accessToken: 'tok-123' }}
        fetchFn={options.fetchFn}
      >
        <Layout>
          <LocationEcho />
          <Routes>
            <Route path="/events" element={<EventsPage />} />
            <Route path="/bookings" element={<h1>My Bookings</h1>} />
            <Route path="/login" element={<h1>Sign in</h1>} />
          </Routes>
        </Layout>
      </AuthProvider>
    </MemoryRouter>
  );
  return render(options.strict ? <StrictMode>{tree}</StrictMode> : tree);
}

describe('Events discovery, filters, and booking flows (U02, U03, U04, U06, U12)', () => {
  afterEach(() => {
    delete window.Razorpay;
  });

  it('appends a second catalogue page and keeps the first seats visible', async () => {
    const user = userEvent.setup();
    const fetchFn = vi.fn<typeof fetch>(async input => String(input).includes('cursor=more')
      ? Response.json({ events: [makeEvent({ id: 'two', name: 'Second event' })] })
      : Response.json({ events: [makeEvent()], nextCursor: 'more' }));
    renderEventsPage({ fetchFn });
    await user.click(await screen.findByRole('button', { name: 'Load more events' }));
    expect(await screen.findByText('Second event')).toBeVisible();
    expect(screen.getByText('Midnight Quartet')).toBeVisible();
    expect(screen.queryByText('Load more events')).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('ignores an older browser location when the customer has picked a city', async () => {
    const user = userEvent.setup();
    let resolve!: PositionCallback;
    const original = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
    Object.defineProperty(navigator, 'geolocation', { configurable: true,
      value: { getCurrentPosition: (cb: PositionCallback) => { resolve = cb; } } });
    try {
      renderEventsPage({ fetchFn: async () => Response.json({ events: [makeEvent()] }) });
      await user.click(await screen.findByRole('button', { name: 'Use my location' }));
      const city = screen.getByRole('button', { name: 'Mumbai' });
      await user.click(city);
      act(() => resolve({ coords: { latitude: 15, longitude: 70 } } as GeolocationPosition));
      expect(city).toHaveAttribute('aria-pressed', 'true');
    } finally {
      if (original) Object.defineProperty(navigator, 'geolocation', original);
      else Reflect.deleteProperty(navigator, 'geolocation');
    }
  });

  it('switches layouts and limits both the catalogue and the map to bookable events without another request', async () => {
    const user = userEvent.setup();
    const events = [
      makeEvent({ latitude: 18.922, longitude: 72.8347 }),
      makeEvent({ id: 'sold', name: 'Full house', seatsAvailable: 0, latitude: 19, longitude: 73 }),
      makeEvent({ id: 'past', name: 'Past show', startsAt: '2020-01-01T10:00:00Z' })
    ];
    const fetchFn = vi.fn(async () => Response.json({ events }));
    renderEventsPage({ fetchFn });
    await screen.findByText('Midnight Quartet');
    await user.type(screen.getByLabelText('Event name'), 'Quart');
    const list = screen.getByRole('button', { name: 'List view' });
    await user.click(list);
    expect(list).toHaveAttribute('aria-pressed', 'true');
    const available = screen.getByRole('checkbox', { name: 'Available only' });
    await user.click(available);
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('Showing 1 event')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Show venue map' }));
    const venues = screen.getByRole('region', { name: 'Mapped events' });
    expect(within(venues).queryByText('Full house')).toBeNull();
    await user.click(available);
    expect(within(venues).getByText('Full house')).toBeVisible();
    expect(screen.getAllByRole('article')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Grid view' }));
    expect(list).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('Event name')).toHaveValue('Quart');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('keeps an unfinished search when hiding filters to browse the programme', async () => {
    const user = userEvent.setup();
    renderEventsPage({ fetchFn: async () => Response.json({ events: [makeEvent()] }) });
    expect(await screen.findByText('Midnight Quartet')).toBeVisible();
    await user.type(screen.getByLabelText('Event name'), 'Quartet');
    await user.click(screen.getByRole('button', { name: 'Hide filters' }));
    expect(screen.getByLabelText('Event name')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Book tickets' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Show filters' }));
    expect(screen.getByLabelText('Event name')).toHaveValue('Quartet');
  });

  it('displays sold-out and started upcoming events with disabled Book button and readable reason (U04)', async () => {
    const soldOutEvent = makeEvent({
      id: '00000000-0000-4000-8000-000000000002',
      code: 'SO-01',
      name: 'Sold Out Jazz',
      seatsAvailable: 0
    });
    const startedEvent = makeEvent({
      id: '00000000-0000-4000-8000-000000000003',
      code: 'ST-01',
      name: 'Already Started Show',
      startsAt: '2020-01-01T10:00:00.000Z',
      seatsAvailable: 5
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ events: [soldOutEvent, startedEvent] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    renderEventsPage({ fetchFn: fetchMock });

    await waitFor(() => {
      expect(screen.getByText('Sold Out Jazz')).toBeInTheDocument();
    });

    const soldOutCard = screen.getByText('Sold Out Jazz').closest('article')!;
    expect(within(soldOutCard).getByRole('button', { name: /book/i })).toBeDisabled();
    expect(within(soldOutCard).getByText(/sold out — 0 seats remaining/i)).toBeInTheDocument();

    const startedCard = screen.getByText('Already Started Show').closest('article')!;
    expect(within(startedCard).getByRole('button', { name: /book/i })).toBeDisabled();
    expect(within(startedCard).getByText(/booking closed — this event has started/i)).toBeInTheDocument();
  });

  it('syncs all 5 filter controls to URL, converts day/INR bounds, validates reversed ranges, and discards stale search responses (U02)', async () => {
    const user = userEvent.setup();

    let resolveFirstSearch!: (res: Response) => void;
    const firstSearchPromise = new Promise<Response>((resolve) => {
      resolveFirstSearch = resolve;
    });

    const initialList = [makeEvent()];
    const secondSearchResult = [
      makeEvent({
        id: '00000000-0000-4000-8000-000000000004',
        code: 'TR-02',
        name: 'Trio Night',
        venue: 'Studio B',
        category: 'theatre',
        ticketPriceMinor: 50000
      })
    ];

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events')) {
        return Promise.resolve(
          new Response(JSON.stringify({ events: initialList }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      if (url.includes('name=Stale')) {
        return firstSearchPromise;
      }
      return Promise.resolve(
        new Response(JSON.stringify({ events: secondSearchResult }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );
    });

    renderEventsPage({ fetchFn: fetchMock });

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    // Reversed date and price validation prevents API call
    await user.type(screen.getByLabelText(/from date/i), '2026-12-20');
    await user.type(screen.getByLabelText(/to date/i), '2026-12-19');
    await user.type(screen.getByLabelText(/min price/i), '900');
    await user.type(screen.getByLabelText(/max price/i), '500');
    await user.click(screen.getByRole('button', { name: /apply filters/i }));

    expect(screen.getByText(/end date must be on or after start date/i)).toBeInTheDocument();
    expect(screen.getByText(/maximum price must be greater than or equal to minimum price/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Fix filters and submit stale search first
    await user.click(screen.getByRole('button', { name: /clear/i }));
    await user.type(screen.getByLabelText(/event name/i), 'Stale');
    await user.click(screen.getByRole('button', { name: /apply filters/i }));

    // Immediately change filters and submit newer search before stale search resolves
    await user.clear(screen.getByLabelText(/event name/i));
    await user.type(screen.getByLabelText(/event name/i), 'Trio');
    await user.type(screen.getByLabelText(/venue/i), 'Studio');
    await user.selectOptions(screen.getByLabelText(/category/i), 'theatre');
    await user.type(screen.getByLabelText(/from date/i), '2026-12-15');
    await user.type(screen.getByLabelText(/to date/i), '2026-12-15');
    await user.type(screen.getByLabelText(/min price/i), '19.99');
    await user.type(screen.getByLabelText(/max price/i), '600');
    await user.click(screen.getByRole('button', { name: /apply filters/i }));

    await waitFor(() => {
      expect(screen.getByText('Trio Night')).toBeInTheDocument();
    });

    // Now resolve the stale response with different data; it must be discarded
    resolveFirstSearch(
      new Response(
        JSON.stringify({
          events: [makeEvent({ name: 'Stale Ghost Event' })]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await waitFor(() => {
      expect(screen.queryByText('Stale Ghost Event')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Trio Night')).toBeInTheDocument();

    const searchCall = fetchMock.mock.calls.find(([u]) => String(u).includes('name=Trio'));
    expect(searchCall).toBeDefined();
    const queryStr = String(searchCall![0]).split('?')[1] ?? '';
    const params = new URLSearchParams(queryStr);
    expect(params.get('minPriceMinor')).toBe('1999');
    expect(params.get('maxPriceMinor')).toBe('60000');
    expect(params.get('startsFrom')).toMatch(/^2026-12-15T00:00:00\.000[+-]\d{2}:\d{2}$/);
    expect(params.get('startsBefore')).toMatch(/^2026-12-16T00:00:00\.000[+-]\d{2}:\d{2}$/);
    expect(screen.getByTestId('location-search').textContent).toContain('name=Trio');
  });

  it('prevents double-submit, displays live INR estimate, and shows confirmed receipt for paid Razorpay and free events (U03)', async () => {
    const user = userEvent.setup();
    const evt = makeEvent({ ticketPriceMinor: 75000, seatsAvailable: 3 });

    let capturedOptions: RazorpayCheckoutOptions | null = null;
    window.Razorpay = vi.fn(function (this: unknown, options: RazorpayCheckoutOptions) {
      capturedOptions = options;
      return { open: vi.fn(), on: vi.fn() };
    }) as unknown as RazorpayConstructor;

    let resolveOrder!: (res: Response) => void;
    const orderPromise = new Promise<Response>((resolve) => {
      resolveOrder = resolve;
    });

    let orderCalls = 0;
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events') && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              events: [orderCalls === 0 ? evt : { ...evt, seatsAvailable: 1 }]
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (url.endsWith('/payments/razorpay/config')) {
        return Promise.resolve(Response.json({ enabled: true, keyId: 'rzp_test_1' }));
      }
      if (url.endsWith('/payments/razorpay/order')) {
        orderCalls += 1;
        return orderPromise;
      }
      if (url.endsWith('/payments/razorpay/verify')) {
        return Promise.resolve(
          Response.json({
            booking: {
              id: 'b-101',
              userId: attendeeUser.id,
              eventId: evt.id,
              tickets: 2,
              unitPriceMinor: 75000,
              totalPriceMinor: 150000,
              bookedAt: '2026-12-11T12:00:00.000Z',
              status: 'confirmed',
              cancelledAt: null,
              event: {
                id: evt.id,
                code: evt.code,
                name: evt.name,
                venue: evt.venue,
                startsAt: evt.startsAt
              }
            },
            seatsAvailable: 1,
            payment: {
              orderId: 'order_u03_1',
              paymentId: 'pay_u03_1',
              status: 'paid'
            }
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderEventsPage({ fetchFn: fetchMock });

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /book/i }));
    const dialog = screen.getByRole('dialog');
    const qtyInput = within(dialog).getByLabelText(/quantity/i);

    await user.clear(qtyInput);
    await user.type(qtyInput, '2');

    const expectedEstimate = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR'
    }).format(1500);
    expect(within(dialog).getByText(expectedEstimate)).toBeInTheDocument();

    const payBtn = within(dialog).getByRole('button', { name: /pay .*1,500\.00 with razorpay/i });
    await user.click(payBtn);
    expect(payBtn).toBeDisabled();
    await user.click(payBtn);
    expect(orderCalls).toBe(1);

    resolveOrder(
      Response.json(
        {
          keyId: 'rzp_test_1',
          orderId: 'order_u03_1',
          amountMinor: 150000,
          currency: 'INR',
          event: evt,
          tickets: 2,
          prefill: { email: attendeeUser.email }
        },
        { status: 201 }
      )
    );

    await waitFor(() => {
      expect(capturedOptions).not.toBeNull();
    });

    await act(async () => {
      await capturedOptions!.handler({
        razorpay_order_id: 'order_u03_1',
        razorpay_payment_id: 'pay_u03_1',
        razorpay_signature: 'sig_u03_1'
      });
    });

    await waitFor(() => {
      expect(within(dialog).getByText(/booking confirmed/i)).toBeInTheDocument();
    });
    expect(within(dialog).getByText('b-101')).toBeInTheDocument();
    expect(within(dialog).getByText('pay_u03_1')).toBeInTheDocument();
    expect(within(dialog).getByText('order_u03_1')).toBeInTheDocument();
    expect(within(dialog).getByText(expectedEstimate)).toBeInTheDocument();
  });

  it('explains INSUFFICIENT_SEATS conflict, refreshes catalogue, and preserves valid input (U06)', async () => {
    const user = userEvent.setup();
    const evt = makeEvent({ seatsAvailable: 3 });

    let listCount = 0;
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events')) {
        listCount += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              events: [{ ...evt, seatsAvailable: listCount === 1 ? 3 : 1 }]
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (url.endsWith('/payments/razorpay/config')) {
        return Promise.resolve(Response.json({ enabled: true, keyId: 'rzp_test_1' }));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            error: {
              code: 'INSUFFICIENT_SEATS',
              message: 'Only 1 ticket remains.'
            }
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });

    renderEventsPage({ fetchFn: fetchMock });

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /book/i }));
    const dialog = screen.getByRole('dialog');
    const qtyInput = within(dialog).getByLabelText(/quantity/i);

    await user.clear(qtyInput);
    await user.type(qtyInput, '2');
    await user.click(within(dialog).getByRole('button', { name: /pay .*1,500\.00 with razorpay/i }));

    await waitFor(() => {
      expect(within(dialog).getByRole('alert')).toHaveTextContent(/only 1 ticket remains/i);
    });
    expect(qtyInput).toHaveValue(2);
    await waitFor(() => {
      expect(listCount).toBe(2);
    });
    expect(within(dialog).getByText(/1 of 10 seats left/i)).toBeInTheDocument();
  });

  it('directs attendee to /bookings when booking outcome is unknown after network or 500 failure (U12)', async () => {
    const user = userEvent.setup();
    const evt = makeEvent({ ticketPriceMinor: 0, seatsAvailable: 3 });

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events')) {
        return Promise.resolve(
          new Response(JSON.stringify({ events: [evt] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      return Promise.reject(new TypeError('Network failure'));
    });

    renderEventsPage({ fetchFn: fetchMock });

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /book/i }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /confirm booking/i }));

    await waitFor(() => {
      expect(within(dialog).getByRole('alert')).toHaveTextContent(/my bookings/i);
    });
    expect(within(dialog).getByRole('link', { name: /check my bookings/i })).toHaveAttribute(
      'href',
      '/bookings'
    );
    const confirm = within(dialog).getByRole('button', { name: /confirm booking/i });
    expect(confirm).toBeDisabled();
    await user.click(confirm);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/book'))).toHaveLength(1);
  });

  it('handles 500 unknown booking outcome with /bookings guidance and handles EVENT_STARTED conflict refresh', async () => {
    const user = userEvent.setup();
    const evt = makeEvent({ ticketPriceMinor: 0, seatsAvailable: 5 });
    let listCalls = 0;

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events')) {
        listCalls += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              events: listCalls === 1 ? [evt] : []
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (listCalls === 1) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: { code: 'INTERNAL_ERROR', message: 'Database timeout.' }
            }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            error: { code: 'EVENT_STARTED', message: 'Event has already started.' }
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });

    renderEventsPage({ fetchFn: fetchMock });

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /book/i }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /confirm booking/i }));

    await waitFor(() => {
      expect(within(dialog).getByRole('link', { name: /check my bookings/i })).toBeInTheDocument();
    });

    expect(within(dialog).getByRole('button', { name: /confirm booking/i })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: /^cancel$/i }));
    listCalls = 2;
    await user.click(screen.getByRole('button', { name: /book tickets/i }));
    const reopened = screen.getByRole('dialog');
    await user.click(within(reopened).getByRole('button', { name: /confirm booking/i }));

    await waitFor(() => {
      expect(within(reopened).getByRole('alert')).toHaveTextContent(/already started/i);
    });
    expect(within(reopened).getByRole('button', { name: /confirm booking/i })).toBeDisabled();
  });

  it('preserves applied filters on retry and offers Clear filters when search returns empty (U02, U12)', async () => {
    const user = userEvent.setup();
    let searchCalls = 0;

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.includes('/events/search')) {
        searchCalls += 1;
        if (searchCalls === 1) {
          return Promise.reject(new TypeError('Transient network error'));
        }
        return Promise.resolve(
          new Response(JSON.stringify({ events: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ events: [makeEvent()] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );
    });

    renderEventsPage({ initialEntry: '/events?name=NoMatch', fetchFn: fetchMock });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/unable to reach/i);
    });
    expect(screen.getByLabelText(/event name/i)).toHaveValue('NoMatch');

    await user.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByText(/no upcoming events match your filters/i)).toBeInTheDocument();
    });

    const clearButtons = screen.getAllByRole('button', { name: /clear filters/i });
    await user.click(clearButtons[clearButtons.length - 1]!);

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });
    expect(screen.getByTestId('location-search').textContent).toBe('');
  });

  it('updates cached events after booking without triggering React cross-component setState warnings', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const user = userEvent.setup();
      const evt = makeEvent({ ticketPriceMinor: 0, seatsAvailable: 3 });

      const fetchMock = vi.fn<typeof fetch>((input, init) => {
        const url = String(input);
        if (url.split('?')[0]!.endsWith('/events') && (!init?.method || init.method === 'GET')) {
          return Promise.resolve(
            new Response(JSON.stringify({ events: [evt] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' }
            })
          );
        }
        if (url.endsWith(`/events/${evt.id}/book`)) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                booking: {
                  id: 'b-102',
                  userId: attendeeUser.id,
                  eventId: evt.id,
                  tickets: 1,
                  unitPriceMinor: 0,
                  totalPriceMinor: 0,
                  bookedAt: '2026-12-11T12:00:00.000Z',
                  status: 'confirmed',
                  cancelledAt: null,
                  event: {
                    id: evt.id,
                    code: evt.code,
                    name: evt.name,
                    venue: evt.venue,
                    startsAt: evt.startsAt
                  }
                },
                seatsAvailable: 2
              }),
              { status: 201, headers: { 'Content-Type': 'application/json' } }
            )
          );
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

      renderEventsPage({ fetchFn: fetchMock, strict: true });
      await waitFor(() => {
        expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /book/i }));
      const dialog = screen.getByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: /confirm booking/i }));

      await waitFor(() => {
        expect(within(dialog).getByText(/booking confirmed/i)).toBeInTheDocument();
      });

      const crossUpdateErrors = errorSpy.mock.calls.filter((args) =>
        args.some((arg) => typeof arg === 'string' && arg.includes('Cannot update a component'))
      );
      expect(crossUpdateErrors).toEqual([]);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('keeps the confirmation receipt dialog open and readable when post-booking refresh drops the event', async () => {
    const user = userEvent.setup();
    const evt = makeEvent({ ticketPriceMinor: 0, seatsAvailable: 3 });
    let listCalls = 0;

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events') && (!init?.method || init.method === 'GET')) {
        listCalls += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              events: listCalls === 1 ? [evt] : []
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (url.endsWith(`/events/${evt.id}/book`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              booking: {
                id: 'b-drop-1',
                userId: attendeeUser.id,
                eventId: evt.id,
                tickets: 1,
                unitPriceMinor: 0,
                totalPriceMinor: 0,
                bookedAt: '2026-12-11T12:00:00.000Z',
                status: 'confirmed',
                cancelledAt: null,
                event: {
                  id: evt.id,
                  code: evt.code,
                  name: evt.name,
                  venue: evt.venue,
                  startsAt: evt.startsAt
                }
              },
              seatsAvailable: 2
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderEventsPage({ fetchFn: fetchMock });

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /book/i }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /confirm booking/i }));

    await waitFor(() => {
      expect(listCalls).toBe(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    const openDialog = screen.getByRole('dialog');
    expect(within(openDialog).getByText(/booking confirmed/i)).toBeInTheDocument();
    expect(within(openDialog).getByText(/reserved 1 ticket for midnight quartet\./i)).toBeInTheDocument();
    expect(within(openDialog).getByText('b-drop-1')).toBeInTheDocument();

    await user.click(within(openDialog).getByRole('button', { name: /done/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('moves focus to Done button on booking confirmation, keeps exact UUID in first <dd>, copies reference outside <dd>, and closes on Escape', async () => {
    const user = userEvent.setup();
    const evt = makeEvent({ ticketPriceMinor: 0, seatsAvailable: 3 });
    const bookingUuid = '11111111-2222-4333-8444-555555555555';

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url.split('?')[0]!.endsWith('/events') && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(JSON.stringify({ events: [evt] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      if (url.endsWith(`/events/${evt.id}/book`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              booking: {
                id: bookingUuid,
                userId: attendeeUser.id,
                eventId: evt.id,
                tickets: 1,
                unitPriceMinor: 0,
                totalPriceMinor: 0,
                bookedAt: '2026-12-11T12:00:00.000Z',
                status: 'confirmed',
                cancelledAt: null,
                event: {
                  id: evt.id,
                  code: evt.code,
                  name: evt.name,
                  venue: evt.venue,
                  startsAt: evt.startsAt
                }
              },
              seatsAvailable: 2
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderEventsPage({ fetchFn: fetchMock });

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    const bookTrigger = screen.getByRole('button', { name: /book tickets/i });
    bookTrigger.focus();
    await user.click(bookTrigger);

    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /confirm booking/i }));

    await waitFor(() => {
      expect(within(dialog).getByText(/booking confirmed/i)).toBeInTheDocument();
    });

    const doneBtn = within(dialog).getByRole('button', { name: 'Done' });
    expect(doneBtn).toHaveFocus();

    expect(dialog.querySelector('dd')?.textContent?.trim()).toBe(bookingUuid);

    const writeTextSpy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const copyBtn = within(dialog).getByRole('button', { name: /copy reference/i });
    expect(copyBtn.closest('dd')).toBeNull();
    await user.click(copyBtn);
    expect(writeTextSpy).toHaveBeenCalledWith(bookingUuid);
    writeTextSpy.mockRestore();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(bookTrigger).toHaveFocus();
  });

  it('does not flash unfiltered cached events when mounted on a filtered /events?... route', async () => {
    const user = userEvent.setup();
    const cachedEvent = makeEvent({
      id: '00000000-0000-4000-8000-000000000091',
      code: 'CACHED-1',
      name: 'Cached Unfiltered Show'
    });
    const filteredEvent = makeEvent({
      id: '00000000-0000-4000-8000-000000000092',
      code: 'FILT-1',
      name: 'Filtered Jazz'
    });

    let resolveSearch!: (res: Response) => void;
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.includes('/events/search')) {
        return new Promise<Response>((resolve) => {
          resolveSearch = resolve;
        });
      }
      return Promise.resolve(
        new Response(JSON.stringify({ events: [cachedEvent] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );
    });

    function CacheSeeder() {
      const { setCachedEvents } = useAuth();
      const navigate = useNavigate();
      return (
        <button
          type="button"
          onClick={() => {
            setCachedEvents([cachedEvent]);
            navigate('/events?name=Filtered');
          }}
        >
          Open filtered events
        </button>
      );
    }

    render(
      <MemoryRouter initialEntries={['/seed']}>
        <AuthProvider
          initialSession={{ user: attendeeUser, accessToken: 'tok-123' }}
          fetchFn={fetchMock}
        >
          <Layout>
            <Routes>
              <Route path="/seed" element={<CacheSeeder />} />
              <Route path="/events" element={<EventsPage />} />
            </Routes>
          </Layout>
        </AuthProvider>
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: 'Open filtered events' }));

    expect(screen.getByText(/loading upcoming events/i)).toBeInTheDocument();
    expect(screen.queryByText('Cached Unfiltered Show')).not.toBeInTheDocument();

    resolveSearch(
      new Response(JSON.stringify({ events: [filteredEvent] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    await waitFor(() => {
      expect(screen.getByText('Filtered Jazz')).toBeInTheDocument();
    });
  });

  it('supports location nearby-first sorting, Show venue map toggle, and Check on map focus in EventsPage', async () => {
    const user = userEvent.setup();
    const goaEvent = makeEvent({
      id: 'evt-goa',
      code: 'GOA-1',
      name: 'Goa Sunset Play',
      venue: 'Campal Stage',
      startsAt: '2099-12-18T14:00:00.000Z',
      latitude: 15.4989,
      longitude: 73.8165,
      locationLabel: 'Campal, Panaji, Goa'
    });
    const mumbaiEvent = makeEvent({
      id: 'evt-bom',
      code: 'BOM-1',
      name: 'Harbour Quartet',
      venue: 'Harbour Hall',
      startsAt: '2099-12-25T14:00:00.000Z',
      latitude: 18.922,
      longitude: 72.8347,
      locationLabel: 'Colaba Waterfront, Mumbai'
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ events: [goaEvent, mumbaiEvent] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    renderEventsPage({ fetchFn: fetchMock });

    await waitFor(() => {
      expect(screen.getByText('Goa Sunset Play')).toBeInTheDocument();
    });

    // Map is hidden by default until toggled or Check on map is clicked
    expect(screen.queryByTestId('leaflet-map-canvas')).not.toBeInTheDocument();

    const mumbaiBtn = screen.getByRole('button', { name: 'Mumbai' });
    await user.click(mumbaiBtn);

    const cards = screen.getAllByRole('article');
    expect(cards[0]).toHaveTextContent('Harbour Quartet');
    expect(cards[0]).toHaveTextContent('0.0 km away');
    expect(cards[1]).toHaveTextContent('Goa Sunset Play');

    const sortToggle = screen.getByRole('button', { name: /sort nearby first/i });
    expect(sortToggle).toHaveAttribute('aria-pressed', 'true');
    await user.click(sortToggle);
    expect(sortToggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByRole('article')[0]).toHaveTextContent('Goa Sunset Play');

    await user.click(sortToggle);
    expect(screen.getAllByRole('article')[0]).toHaveTextContent('Harbour Quartet');

    const goaCard = screen.getByText('Goa Sunset Play').closest('article')!;
    await user.click(within(goaCard).getByRole('button', { name: /check on map/i }));

    const main = screen.getByRole('main');
    expect(within(main).getByTestId('leaflet-map-canvas')).toBeInTheDocument();
    expect(within(main).getByText(/Goa Sunset Play at Campal Stage/i)).toBeInTheDocument();
    expect(within(main).getAllByText(/15\.4989, 73\.8165/).length).toBeGreaterThan(0);
  });
});
