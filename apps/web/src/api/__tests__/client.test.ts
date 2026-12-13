import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ApiError, UnknownOutcomeError, createApiClient, resolveBaseUrl } from '../client.ts';

describe('API client', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('reuses an unresolved write key across reloads and rotates it after a receipt', async () => {
    const headers: (string | null)[] = [];
    const options = {
      getUserId: () => 'admin',
      getAccessToken: () => 'token',
      fetchFn: vi.fn<typeof fetch>(async (_, init) => {
        headers.push(new Headers(init?.headers).get('Idempotency-Key'));
        if (headers.length === 1) throw new Error('Lost response');
        return Response.json({ event: { id: 'concert', capacity: 12, seatsAvailable: 11 } });
      })
    };
    await expect(createApiClient(options).addSeats('concert', 2)).rejects.toThrow();
    await createApiClient(options).addSeats('concert', 2);
    await createApiClient(options).addSeats('concert', 2);
    expect(headers[0]).toBeTruthy();
    expect(headers[0]).toEqual(headers[1]);
    expect(headers[1]).not.toEqual(headers[2]);
  });

  it('keeps the deadline active while a booking receipt is still downloading', async () => {
    vi.useFakeTimers();
    const client = createApiClient({
      getAccessToken: () => 'token',
      timeoutMs: 100,
      fetchFn: async (_, init) => {
        const stream = new ReadableStream({
          start(controller) {
            init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
            // A server can send headers and stall before the last byte of JSON.
            setTimeout(() => {
              if (!init?.signal?.aborted) {
                controller.enqueue(new TextEncoder().encode('{}'));
                controller.close();
              }
            }, 500);
          }
        });
        return new Response(stream, { headers: { 'Content-Type': 'application/json' } });
      }
    });
    const outcome = expect(client.bookEvent('event', 1)).rejects.toThrow(/timed out/i);
    await Promise.all([outcome, vi.advanceTimersByTimeAsync(500)]);
  });

  it('does not expire a new session when the previous request returns 401', async () => {
    let token = 'previous';
    const onUnauthorized = vi.fn();
    const client = createApiClient({
      getAccessToken: () => token,
      onUnauthorized,
      fetchFn: async () => new Response(null, { status: 401 })
    });
    const pending = client.getMyBookings();
    token = 'current';
    await expect(pending).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('treats a successful status without a receipt as an unknown booking outcome', async () => {
    const client = createApiClient({
      getAccessToken: () => 'token',
      fetchFn: async () => new Response(null, { status: 201 })
    });
    await expect(client.bookEvent('event', 1)).rejects.toBeInstanceOf(UnknownOutcomeError);
  });

  it('sends bearer token from memory only and never reads or writes web storage', async () => {
    const lsGetSpy = vi.spyOn(Storage.prototype, 'getItem');
    const lsSetSpy = vi.spyOn(Storage.prototype, 'setItem');

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ events: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    const client = createApiClient({
      baseUrl: 'http://localhost:4000/api',
      fetchFn: fetchMock,
      getAccessToken: () => 'mem-token-123'
    });

    const events = await client.listEvents();
    expect(events).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://localhost:4000/api/events');
    const headers = new Headers(init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer mem-token-123');
    expect(lsGetSpy).not.toHaveBeenCalled();
    expect(lsSetSpy).not.toHaveBeenCalled();

    lsGetSpy.mockRestore();
    lsSetSpy.mockRestore();
  });

  it('triggers onUnauthorized on protected 401 responses but not on login 401 INVALID_CREDENTIALS', async () => {
    const onUnauthorized = vi.fn();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' }
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'INVALID_TOKEN', message: 'Token expired.' }
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const client = createApiClient({
      baseUrl: 'http://localhost:4000/api',
      fetchFn: fetchMock,
      getAccessToken: () => 'expired-token',
      onUnauthorized
    });

    await expect(client.login('user@example.com', 'wrongpass')).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS'
    });
    expect(onUnauthorized).not.toHaveBeenCalled();

    await expect(client.getMyBookings()).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('handles 204 empty responses on delete and parses fieldErrors on 400 validation errors', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Validation failed.',
              fieldErrors: { code: 'Event code already exists.' }
            }
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const client = createApiClient({
      baseUrl: 'http://localhost:4000/api',
      fetchFn: fetchMock,
      getAccessToken: () => 'admin-token'
    });

    await expect(client.deleteEvent('00000000-0000-4000-8000-000000000001')).resolves.toBeUndefined();

    await expect(
      client.createEvent({
        code: 'DUP',
        name: 'Test',
        venue: 'Hall',
        category: 'concert',
        startsAt: '2099-12-15T14:00:00.000Z',
        ticketPriceMinor: 5000,
        capacity: 10
      })
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { code: 'Event code already exists.' }
    });
  });

  it('throws UnknownOutcomeError on network failure without crashing', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    const client = createApiClient({
      baseUrl: 'http://localhost:4000/api',
      fetchFn: fetchMock,
      getAccessToken: () => 'token'
    });

    await expect(client.bookEvent('evt-1', 2)).rejects.toBeInstanceOf(UnknownOutcomeError);
  });

  it('falls back to http://localhost:4000/api when VITE_API_URL or configured baseUrl is blank', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ events: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
    );

    vi.stubEnv('VITE_API_URL', '');
    expect(resolveBaseUrl()).toBe('http://localhost:4000/api');
    await createApiClient({ fetchFn: fetchMock, getAccessToken: () => 'tok' }).listEvents();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:4000/api/events');

    vi.stubEnv('VITE_API_URL', '   ');
    await createApiClient({ fetchFn: fetchMock, getAccessToken: () => 'tok' }).listEvents();
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://localhost:4000/api/events');

    await createApiClient({
      baseUrl: '   ',
      fetchFn: fetchMock,
      getAccessToken: () => 'tok'
    }).listEvents();
    expect(fetchMock.mock.calls[2]?.[0]).toBe('http://localhost:4000/api/events');

    await createApiClient({
      baseUrl: '/api///',
      fetchFn: fetchMock,
      getAccessToken: () => 'tok'
    }).listEvents();
    expect(fetchMock.mock.calls[3]?.[0]).toBe('/api/events');
  });

  it('normalizes HTTPS AWS API URLs and relative /api paths from VITE_API_URL without double slashes', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ events: [], userLocation: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
    );

    vi.stubEnv('VITE_API_URL', 'https://api.seatcue.example.com/api/');
    expect(resolveBaseUrl()).toBe('https://api.seatcue.example.com/api');
    await createApiClient({ fetchFn: fetchMock, getAccessToken: () => 'tok' }).listEvents();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.seatcue.example.com/api/events');

    vi.stubEnv('VITE_API_URL', '  https://api.seatcue.example.com/api///  ');
    expect(resolveBaseUrl()).toBe('https://api.seatcue.example.com/api');
    await createApiClient({ fetchFn: fetchMock }).getPublicEvents();
    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://api.seatcue.example.com/api/public/events');

    vi.stubEnv('VITE_API_URL', '/api');
    expect(resolveBaseUrl()).toBe('/api');
    await createApiClient({ fetchFn: fetchMock, getAccessToken: () => 'tok' }).listEvents();
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/api/events');

    vi.stubEnv('VITE_API_URL', '/api/');
    expect(resolveBaseUrl()).toBe('/api');
    await createApiClient({ fetchFn: fetchMock }).getPublicEvents();
    expect(fetchMock.mock.calls[3]?.[0]).toBe('/api/public/events');
  });

  it('calls GET /api/public/events without auth and appends lat/lng when provided', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ events: [], userLocation: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            events: [
              {
                id: 'evt-1',
                code: 'MQ-01',
                name: 'Midnight Quartet',
                venue: 'Harbour Hall',
                category: 'concert',
                startsAt: '2099-12-20T14:00:00.000Z',
                ticketPriceMinor: 75000,
                capacity: 10,
                seatsAvailable: 5,
                latitude: 18.922,
                longitude: 72.8347,
                locationLabel: 'Colaba Waterfront, Mumbai',
                distanceKm: 0
              }
            ],
            userLocation: { lat: 18.922, lng: 72.8347 }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const client = createApiClient({
      baseUrl: 'http://localhost:4000/api',
      fetchFn: fetchMock
    });

    const withoutLocation = await client.getPublicEvents();
    expect(withoutLocation).toEqual({ events: [], userLocation: null });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:4000/api/public/events');
    const firstHeaders = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(firstHeaders.has('Authorization')).toBe(false);

    const withLocation = await client.getPublicEvents({ lat: 18.922, lng: 72.8347 });
    expect(withLocation.userLocation).toEqual({ lat: 18.922, lng: 72.8347 });
    expect(withLocation.events[0]?.distanceKm).toBe(0);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      'http://localhost:4000/api/public/events?lat=18.922&lng=72.8347'
    );
  });

  it('calls GET /api/admin/bookings with auth header and optional eventId/status filters', async () => {
    const payload = {
      bookings: [],
      summary: {
        totalBookings: 0,
        confirmedBookings: 0,
        cancelledBookings: 0,
        confirmedTickets: 0,
        confirmedRevenueMinor: 0
      }
    };
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
    );

    const client = createApiClient({
      baseUrl: 'http://localhost:4000/api',
      fetchFn: fetchMock,
      getAccessToken: () => 'admin-jwt'
    });

    await client.getAdminBookings();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:4000/api/admin/bookings');
    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.get('Authorization')).toBe('Bearer admin-jwt');

    await client.getAdminBookings({
      eventId: '00000000-0000-4000-8000-000000000001',
      status: 'confirmed'
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      'http://localhost:4000/api/admin/bookings?eventId=00000000-0000-4000-8000-000000000001&status=confirmed'
    );
  });

  it('calls Razorpay config, order, and verify endpoints with auth and validates payloads', async () => {
    const sampleEvent = {
      id: 'evt-1',
      code: 'MQ-01',
      name: 'Midnight Quartet',
      venue: 'Harbour Hall',
      category: 'concert' as const,
      startsAt: '2099-12-20T14:00:00.000Z',
      ticketPriceMinor: 75000,
      capacity: 10,
      seatsAvailable: 5
    };
    const verifyResponse = {
      booking: {
        id: 'b-rzp-1',
        userId: 'u-1',
        eventId: 'evt-1',
        tickets: 2,
        unitPriceMinor: 75000,
        totalPriceMinor: 150000,
        bookedAt: '2026-12-12T10:00:00.000Z',
        status: 'confirmed' as const,
        cancelledAt: null,
        event: {
          id: 'evt-1',
          code: 'MQ-01',
          name: 'Midnight Quartet',
          venue: 'Harbour Hall',
          startsAt: '2099-12-20T14:00:00.000Z'
        }
      },
      seatsAvailable: 3,
      payment: {
        orderId: 'order_123',
        paymentId: 'pay_456',
        status: 'paid' as const
      }
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ enabled: true, keyId: 'rzp_test_abc' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            keyId: 'rzp_test_abc',
            orderId: 'order_123',
            amountMinor: 150000,
            currency: 'INR',
            event: sampleEvent,
            tickets: 2,
            prefill: { email: 'asha@seatcue.local' }
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(verifyResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

    const client = createApiClient({
      baseUrl: 'http://localhost:4000/api',
      fetchFn: fetchMock,
      getAccessToken: () => 'user-jwt'
    });

    const config = await client.getRazorpayConfig();
    expect(config).toEqual({ enabled: true, keyId: 'rzp_test_abc' });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:4000/api/payments/razorpay/config');

    const order = await client.createRazorpayOrder('evt-1', 2);
    expect(order.orderId).toBe('order_123');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://localhost:4000/api/payments/razorpay/order');

    const verified = await client.verifyRazorpayPayment({
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_456',
      razorpay_signature: 'sig_789'
    });
    expect(verified.payment.paymentId).toBe('pay_456');
    expect(fetchMock.mock.calls[2]?.[0]).toBe('http://localhost:4000/api/payments/razorpay/verify');
  });
});
