import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../../App.tsx';
import type { AdminBookingItem, AdminBookingsSummary, EventItem, User } from '../../types/api.ts';

const adminUser: User = { id: 'a-1', email: 'admin@seatcue.local', role: 'admin' };
const regularUser: User = { id: 'u-1', email: 'asha@seatcue.local', role: 'user' };

function makeEvent(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    code: 'MQ-01',
    name: 'Midnight Quartet',
    venue: 'Harbour Hall',
    category: 'concert',
    startsAt: '2099-12-20T14:00:00.000Z',
    ticketPriceMinor: 75000,
    capacity: 20,
    seatsAvailable: 14,
    ...overrides
  };
}

function makeAdminBooking(overrides: Partial<AdminBookingItem> = {}): AdminBookingItem {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    userId: 'u-1',
    customerEmail: 'asha@seatcue.local',
    eventId: '00000000-0000-4000-8000-000000000001',
    tickets: 2,
    unitPriceMinor: 75000,
    totalPriceMinor: 150000,
    bookedAt: '2026-12-10T10:00:00.000Z',
    status: 'confirmed',
    cancelledAt: null,
    event: {
      id: '00000000-0000-4000-8000-000000000001',
      code: 'MQ-01',
      name: 'Midnight Quartet',
      venue: 'Harbour Hall',
      startsAt: '2099-12-20T14:00:00.000Z'
    },
    ...overrides
  };
}

function summarize(bookings: AdminBookingItem[]): AdminBookingsSummary {
  let confirmedBookings = 0;
  let cancelledBookings = 0;
  let confirmedTickets = 0;
  let confirmedRevenueMinor = 0;

  for (const booking of bookings) {
    if (booking.status === 'confirmed') {
      confirmedBookings += 1;
      confirmedTickets += booking.tickets;
      confirmedRevenueMinor += booking.totalPriceMinor;
    } else {
      cancelledBookings += 1;
    }
  }

  return {
    totalBookings: bookings.length,
    confirmedBookings,
    cancelledBookings,
    confirmedTickets,
    confirmedRevenueMinor
  };
}

function formatInr(rupees: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(rupees);
}

describe('Admin Ticket sales (/admin/bookings)', () => {
  it('loads captured payments without allocated tickets on demand', async () => {
    const user = userEvent.setup();
    const fetchFn = vi.fn<typeof fetch>(async input => {
      if (String(input).endsWith('/refunds')) return Response.json({
        refunds: [{ paymentId: 'pay_late', bookingId: null, amountMinor: '75000' }]
      });
      if (String(input).endsWith('/events')) return Response.json({ events: [] });
      return Response.json({ bookings: [], summary: summarize([]) });
    });
    render(
      <MemoryRouter initialEntries={['/admin/bookings']}>
        <AppShell initialSession={{ user: adminUser, accessToken: 'admin' }} fetchFn={fetchFn} />
      </MemoryRouter>
    );
    await user.click(screen.getByRole('button', { name: 'Refunds' }));
    expect(await screen.findByText('pay_late')).toBeVisible();
    expect(screen.getByText('No tickets allocated')).toBeVisible();
  });

  it('sorts purchases by the original booking total without requesting new sales data', async () => {
    const user = userEvent.setup();
    const bookings = [
      makeAdminBooking(),
      makeAdminBooking({ id: 'large', tickets: 4, totalPriceMinor: 300000, bookedAt: '2026-12-01T10:00:00Z' })
    ];
    const fetchFn = vi.fn(async (url: RequestInfo | URL) => String(url).includes('/admin/bookings')
      ? Response.json({ bookings, summary: summarize(bookings) })
      : Response.json({ events: [makeEvent()] }));
    render(
      <MemoryRouter initialEntries={['/admin/bookings']}>
        <AppShell initialSession={{ user: adminUser, accessToken: 'tok-admin' }} fetchFn={fetchFn} />
      </MemoryRouter>
    );
    const sort = await screen.findByRole('combobox', { name: 'Sort purchases' });
    const calls = fetchFn.mock.calls.length;
    await user.selectOptions(sort, 'Highest total');
    expect(screen.getAllByRole('article')[0]).toHaveTextContent('large');
    await user.selectOptions(sort, 'Newest first');
    expect(screen.getAllByRole('article')[0]).toHaveTextContent(bookings[0]!.id);
    expect(fetchFn).toHaveBeenCalledTimes(calls);
  });

  it('denies access to regular users on /admin/bookings and hides Ticket sales nav link', () => {
    render(
      <MemoryRouter initialEntries={['/admin/bookings']}>
        <AppShell initialSession={{ user: regularUser, accessToken: 'tok-user' }} />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ticket sales' })).not.toBeInTheDocument();
  });

  it('displays summary totals, buyer email, ticket count, INR totals, and Copy reference for admin', async () => {
    const user = userEvent.setup();
    const eventA = makeEvent();
    const confirmed = makeAdminBooking();
    const cancelled = makeAdminBooking({
      id: '22222222-2222-4222-8222-222222222222',
      userId: 'u-2',
      customerEmail: 'vikram@seatcue.local',
      tickets: 3,
      unitPriceMinor: 50000,
      totalPriceMinor: 150000,
      status: 'cancelled',
      cancelledAt: '2026-12-11T09:30:00.000Z',
      event: {
        id: '00000000-0000-4000-8000-000000000002',
        code: 'JN-02',
        name: 'Jazz Night',
        venue: 'City Stage',
        startsAt: '2099-12-22T18:00:00.000Z'
      }
    });
    const allBookings = [confirmed, cancelled];

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.includes('/admin/bookings')) {
        return Promise.resolve(
          Response.json({ bookings: allBookings, summary: summarize(allBookings) })
        );
      }
      if (url.endsWith('/events')) {
        return Promise.resolve(Response.json({ events: [eventA] }));
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    render(
      <MemoryRouter initialEntries={['/admin/bookings']}>
        <AppShell
          initialSession={{ user: adminUser, accessToken: 'tok-admin' }}
          fetchFn={fetchMock}
        />
      </MemoryRouter>
    );

    expect(screen.getByText('Loading ticket sales…')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('asha@seatcue.local')).toBeInTheDocument();
    });

    expect(
      within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', {
        name: 'Ticket sales'
      })
    ).toBeInTheDocument();

    const summary = screen.getByLabelText('Sales summary');
    expect(within(summary).getByText('Confirmed bookings')).toBeInTheDocument();
    expect(within(summary).getByText('Tickets sold')).toBeInTheDocument();
    expect(within(summary).getByText('Confirmed value')).toBeInTheDocument();
    expect(within(summary).getByText('Cancelled')).toBeInTheDocument();
    expect(within(summary).getByText('2')).toBeInTheDocument();
    expect(within(summary).getByText(formatInr(1500))).toBeInTheDocument();

    const firstArticle = screen.getByText('asha@seatcue.local').closest('article')!;
    expect(within(firstArticle).getByText('2 tickets')).toBeInTheDocument();
    expect(within(firstArticle).getByText(formatInr(750))).toBeInTheDocument();
    expect(within(firstArticle).getByText(formatInr(1500))).toBeInTheDocument();
    expect(within(firstArticle).getByText('MQ-01')).toBeInTheDocument();
    expect(within(firstArticle).getByText('Midnight Quartet')).toBeInTheDocument();
    expect(within(firstArticle).getByText('Harbour Hall')).toBeInTheDocument();

    const secondArticle = screen.getByText('vikram@seatcue.local').closest('article')!;
    expect(within(secondArticle).getByText('3 tickets')).toBeInTheDocument();
    expect(within(secondArticle).getByText('Cancelled at')).toBeInTheDocument();

    const writeTextSpy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await user.click(within(firstArticle).getByRole('button', { name: 'Copy reference' }));
    expect(writeTextSpy).toHaveBeenCalledWith(confirmed.id);
    await waitFor(() => {
      expect(within(firstArticle).getByRole('button', { name: 'Copied reference' })).toBeInTheDocument();
    });
    writeTextSpy.mockRestore();
  });

  it('filters by event select (synced with ?eventId=), status buttons, search query, and announces Refresh', async () => {
    const user = userEvent.setup();
    const eventA = makeEvent();
    const eventB = makeEvent({
      id: '00000000-0000-4000-8000-000000000002',
      code: 'JN-02',
      name: 'Jazz Night',
      venue: 'City Stage'
    });
    const bookingA = makeAdminBooking();
    const bookingB = makeAdminBooking({
      id: '22222222-2222-4222-8222-222222222222',
      userId: 'u-2',
      customerEmail: 'vikram@seatcue.local',
      eventId: eventB.id,
      status: 'cancelled',
      cancelledAt: '2026-12-11T09:30:00.000Z',
      event: {
        id: eventB.id,
        code: eventB.code,
        name: eventB.name,
        venue: eventB.venue,
        startsAt: eventB.startsAt
      }
    });
    const allBookings = [bookingA, bookingB];
    const requestedBookingUrls: string[] = [];

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/events')) {
        return Promise.resolve(Response.json({ events: [eventA, eventB] }));
      }
      if (url.includes('/admin/bookings')) {
        requestedBookingUrls.push(url);
        const parsed = new URL(url);
        const eventId = parsed.searchParams.get('eventId');
        const status = parsed.searchParams.get('status');
        const filtered = allBookings.filter((b) => {
          if (eventId && b.eventId !== eventId) return false;
          if (status && b.status !== status) return false;
          return true;
        });
        return Promise.resolve(
          Response.json({ bookings: filtered, summary: summarize(filtered) })
        );
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    render(
      <MemoryRouter initialEntries={[`/admin/bookings?eventId=${eventB.id}`]}>
        <AppShell
          initialSession={{ user: adminUser, accessToken: 'tok-admin' }}
          fetchFn={fetchMock}
        />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('vikram@seatcue.local')).toBeInTheDocument();
    });
    expect(screen.queryByText('asha@seatcue.local')).not.toBeInTheDocument();

    const eventSelect = screen.getByLabelText('Filter by event') as HTMLSelectElement;
    expect(eventSelect.value).toBe(eventB.id);

    await user.selectOptions(eventSelect, '');
    await waitFor(() => {
      expect(screen.getByText('asha@seatcue.local')).toBeInTheDocument();
    });
    expect(screen.getByText('vikram@seatcue.local')).toBeInTheDocument();

    const confirmedBtn = screen.getByRole('button', { name: 'Confirmed' });
    await user.click(confirmedBtn);
    await waitFor(() => {
      expect(confirmedBtn).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByText('vikram@seatcue.local')).not.toBeInTheDocument();
    });
    expect(requestedBookingUrls.some((u) => u.includes('status=confirmed'))).toBe(true);

    await user.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() => {
      expect(screen.getByText('vikram@seatcue.local')).toBeInTheDocument();
    });

    const searchInput = screen.getByRole('searchbox', { name: 'Search purchases' });
    await user.type(searchInput, '22222222');
    expect(within(screen.getByLabelText('Sales summary')).getByText(formatInr(0))).toBeInTheDocument();
    expect(screen.getByText('vikram@seatcue.local')).toBeInTheDocument();
    expect(screen.queryByText('asha@seatcue.local')).not.toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, 'no-such-buyer');
    expect(screen.getByRole('heading', { name: 'No matching ticket sales' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('asha@seatcue.local')).toBeInTheDocument();

    const callsBeforeRefresh = requestedBookingUrls.length;
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(requestedBookingUrls.length).toBeGreaterThan(callsBeforeRefresh);
    });
    await waitFor(() => {
      expect(screen.getByText(/ticket sales updated: 2 purchases loaded\./i)).toBeInTheDocument();
    });
  });

  it('shows empty state and error retry state cleanly', async () => {
    const user = userEvent.setup();
    let shouldFail = true;

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/events')) {
        return Promise.resolve(Response.json({ events: [] }));
      }
      if (url.includes('/admin/bookings')) {
        if (shouldFail) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: { code: 'INTERNAL_ERROR', message: 'Database unavailable.' }
              }),
              { status: 500, headers: { 'Content-Type': 'application/json' } }
            )
          );
        }
        return Promise.resolve(
          Response.json({
            bookings: [],
            summary: {
              totalBookings: 0,
              confirmedBookings: 0,
              cancelledBookings: 0,
              confirmedTickets: 0,
              confirmedRevenueMinor: 0
            }
          })
        );
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    render(
      <MemoryRouter initialEntries={['/admin/bookings']}>
        <AppShell
          initialSession={{ user: adminUser, accessToken: 'tok-admin' }}
          fetchFn={fetchMock}
        />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Database unavailable.');
    });

    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'No ticket sales yet' })).toBeInTheDocument();
    });
  });

  it('links from AdminEventsPage header and View buyers row link to /admin/bookings', async () => {
    const user = userEvent.setup();
    const evt = makeEvent();
    const booking = makeAdminBooking();

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/events')) {
        return Promise.resolve(Response.json({ events: [evt] }));
      }
      if (url.includes('/admin/bookings')) {
        return Promise.resolve(
          Response.json({ bookings: [booking], summary: summarize([booking]) })
        );
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    render(
      <MemoryRouter initialEntries={['/admin/events']}>
        <AppShell
          initialSession={{ user: adminUser, accessToken: 'tok-admin' }}
          fetchFn={fetchMock}
        />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Ticket sales' })).toHaveAttribute(
      'href',
      '/admin/bookings'
    );
    const viewBuyersLink = within(main).getByRole('link', { name: 'View buyers' });
    expect(viewBuyersLink).toHaveAttribute('href', `/admin/bookings?eventId=${evt.id}`);

    await user.click(viewBuyersLink);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Ticket sales' })).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByText('asha@seatcue.local')).toBeInTheDocument();
    });
  });
});
