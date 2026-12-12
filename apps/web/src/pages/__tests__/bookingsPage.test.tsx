import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../../auth/AuthContext.tsx';
import { Layout } from '../../components/Layout.tsx';
import { BookingsPage } from '../BookingsPage.tsx';
import type { BookingItem, User } from '../../types/api.ts';

const attendeeUser: User = { id: 'u-1', email: 'asha@seatcue.local', role: 'user' };

function makeBooking(overrides: Partial<BookingItem> = {}): BookingItem {
  return {
    id: 'b-1',
    userId: attendeeUser.id,
    eventId: 'evt-1',
    tickets: 2,
    unitPriceMinor: 75000,
    totalPriceMinor: 150000,
    bookedAt: '2026-12-10T10:00:00.000Z',
    status: 'confirmed',
    cancelledAt: null,
    event: {
      id: 'evt-1',
      code: 'MQ-01',
      name: 'Midnight Quartet',
      venue: 'Harbour Hall',
      startsAt: '2099-12-20T14:00:00.000Z'
    },
    ...overrides
  };
}

function renderBookings(fetchFn: typeof fetch, strict = false) {
  const tree = (
    <MemoryRouter initialEntries={['/bookings']}>
      <AuthProvider
        initialSession={{ user: attendeeUser, accessToken: 'tok-123' }}
        fetchFn={fetchFn}
      >
        <Layout>
          <Routes>
            <Route path="/bookings" element={<BookingsPage />} />
            <Route path="/events" element={<h1>Upcoming events</h1>} />
          </Routes>
        </Layout>
      </AuthProvider>
    </MemoryRouter>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

describe('My Bookings page and cancellation flow (U05, U12)', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows only upcoming confirmed tickets in event order and keeps the search', async () => {
    const user = userEvent.setup();
    const event = makeBooking().event;
    const bookings = [
      makeBooking({ id: 'late' }),
      makeBooking({ id: 'cancelled', status: 'cancelled' }),
      makeBooking({ id: 'past', event: { ...event, startsAt: '2020-01-01T14:00:00Z' } }),
      makeBooking({ id: 'soon', event: { ...event, startsAt: '2099-01-01T14:00:00Z' } })
    ];
    renderBookings(async () => Response.json({ bookings }));
    const search = await screen.findByRole('searchbox', { name: 'Search bookings' });
    await user.type(search, 'hall');
    await user.click(screen.getByRole('button', { name: 'Upcoming (2)' }));
    const cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('soon');
    expect(cards[1]).toHaveTextContent('late');
    expect(search).toHaveValue('hall');
  });

  it('finds a receipt by booking reference and combines search with status', async () => {
    const user = userEvent.setup();
    const bookings = [makeBooking(), makeBooking({ id: 'BQ-778', status: 'cancelled' })];
    renderBookings(async () => Response.json({ bookings }));
    const field = await screen.findByRole('searchbox', { name: 'Search bookings' });
    await user.type(field, 'bq-77');
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('article')).toHaveTextContent('BQ-778');
    await user.click(screen.getByRole('button', { name: /Confirmed \(1\)/ }));
    expect(screen.getByText('No matching bookings')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('article')).toHaveTextContent('b-1');
  });

  it('displays confirmed, cancelled, and past bookings with saved totalPriceMinor and restricts Cancel to eligible entries (U05)', async () => {
    const confirmedUpcoming = makeBooking({ id: 'b-upcoming' });
    const cancelledBooking = makeBooking({
      id: 'b-cancelled',
      status: 'cancelled',
      cancelledAt: '2026-12-10T11:00:00.000Z',
      totalPriceMinor: 150000,
      event: {
        id: 'evt-2',
        code: 'SO-02',
        name: 'Cancelled Jazz',
        venue: 'Studio A',
        startsAt: '2099-12-22T14:00:00.000Z'
      }
    });
    const pastBooking = makeBooking({
      id: 'b-past',
      status: 'confirmed',
      totalPriceMinor: 90000,
      tickets: 1,
      unitPriceMinor: 90000,
      event: {
        id: 'evt-3',
        code: 'PA-03',
        name: 'Past Orchestra',
        venue: 'Grand Hall',
        startsAt: '2020-01-01T10:00:00.000Z'
      }
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({ bookings: [confirmedUpcoming, cancelledBooking, pastBooking] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    renderBookings(fetchMock);

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    expect(screen.getByText('Cancelled Jazz')).toBeInTheDocument();
    expect(screen.getByText('Past Orchestra')).toBeInTheDocument();

    const expected1500 = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR'
    }).format(1500);
    expect(screen.getAllByText(expected1500).length).toBeGreaterThanOrEqual(2);

    const upcomingCard = screen.getByText('Midnight Quartet').closest('article')!;
    expect(within(upcomingCard).getByRole('button', { name: /cancel booking/i })).toBeInTheDocument();

    const cancelledCard = screen.getByText('Cancelled Jazz').closest('article')!;
    expect(
      within(cancelledCard).queryByRole('button', { name: /cancel booking/i })
    ).not.toBeInTheDocument();

    const pastCard = screen.getByText('Past Orchestra').closest('article')!;
    expect(
      within(pastCard).queryByRole('button', { name: /cancel booking/i })
    ).not.toBeInTheDocument();
  });

  it('requires confirmation dialog to cancel and handles BOOKING_ALREADY_CANCELLED by explaining and refreshing (U05)', async () => {
    const user = userEvent.setup();
    const booking = makeBooking({ id: 'b-1' });
    let listCall = 0;

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/bookings/me')) {
        listCall += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              bookings: [
                listCall === 1
                  ? booking
                  : {
                      ...booking,
                      status: 'cancelled',
                      cancelledAt: '2026-12-11T12:05:00.000Z'
                    }
              ]
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (url.endsWith('/bookings/b-1/cancel')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                code: 'BOOKING_ALREADY_CANCELLED',
                message: 'This booking has already been cancelled.'
              }
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected url: ${url}`));
    });

    renderBookings(fetchMock);

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /cancel booking/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Midnight Quartet/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /confirm cancellation/i }));

    await waitFor(() => {
      expect(within(dialog).getByRole('alert')).toHaveTextContent(/already been cancelled/i);
    });
    await waitFor(() => {
      expect(listCall).toBe(2);
    });
  });

  it('rechecks time while open and removes Cancel button once event starts', async () => {
    vi.useFakeTimers();
    const baseTime = new Date('2026-12-15T13:59:58.000Z');
    vi.setSystemTime(baseTime);

    const startsSoon = makeBooking({
      id: 'b-soon',
      event: {
        id: 'evt-soon',
        code: 'SN-01',
        name: 'Starting Soon Quartet',
        venue: 'Harbour Hall',
        startsAt: '2026-12-15T14:00:00.000Z'
      }
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ bookings: [startsSoon] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    renderBookings(fetchMock);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByRole('button', { name: /cancel booking/i })).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2200);
    });

    expect(screen.queryByRole('button', { name: /cancel booking/i })).not.toBeInTheDocument();
  });

  it('updates cached bookings after cancellation without triggering React cross-component setState warnings', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const user = userEvent.setup();
      const booking = makeBooking({ id: 'b-cancel-ok' });
      const cancelled = {
        ...booking,
        status: 'cancelled' as const,
        cancelledAt: '2026-12-11T12:10:00.000Z'
      };
      let cancelledOnce = false;

      const fetchMock = vi.fn<typeof fetch>((input) => {
        const url = String(input);
        if (url.endsWith('/bookings/me')) {
          return Promise.resolve(
            new Response(JSON.stringify({ bookings: [cancelledOnce ? cancelled : booking] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' }
            })
          );
        }
        if (url.endsWith('/bookings/b-cancel-ok/cancel')) {
          cancelledOnce = true;
          return Promise.resolve(
            new Response(
              JSON.stringify({ booking: cancelled, seatsAvailable: 5 }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
          );
        }
        return Promise.reject(new Error(`Unexpected url: ${url}`));
      });

      renderBookings(fetchMock, true);
      await waitFor(() => {
        expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /cancel booking/i }));
      const dialog = screen.getByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: /confirm cancellation/i }));

      await waitFor(() => {
        expect(screen.getByText(/booking cancelled for midnight quartet/i)).toBeInTheDocument();
      });

      const crossUpdateErrors = errorSpy.mock.calls.filter((args) =>
        args.some((arg) => typeof arg === 'string' && arg.includes('Cannot update a component'))
      );
      expect(crossUpdateErrors).toEqual([]);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('keeps booking reference visible on cancelled bookings alongside Cancelled at timestamp', async () => {
    const cancelledBooking = makeBooking({
      id: '11111111-2222-4333-8444-555555555555',
      status: 'cancelled',
      cancelledAt: '2026-12-10T11:00:00.000Z'
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ bookings: [cancelledBooking] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    renderBookings(fetchMock);

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    const card = screen.getByText('Midnight Quartet').closest('article')!;
    expect(within(card).getByText('Booking reference')).toBeInTheDocument();
    expect(within(card).getByText('11111111-2222-4333-8444-555555555555')).toBeInTheDocument();
    expect(within(card).getByText('Cancelled at')).toBeInTheDocument();
  });

  it('filters bookings with All/Confirmed/Cancelled controls and shows distinct filtered-empty message', async () => {
    const user = userEvent.setup();
    const confirmedA = makeBooking({
      id: 'b-conf-1',
      status: 'confirmed',
      event: {
        id: 'evt-1',
        code: 'MQ-01',
        name: 'Midnight Quartet',
        venue: 'Harbour Hall',
        startsAt: '2099-12-20T14:00:00.000Z'
      }
    });
    const cancelledB = makeBooking({
      id: 'b-canc-1',
      status: 'cancelled',
      cancelledAt: '2026-12-10T11:00:00.000Z',
      event: {
        id: 'evt-2',
        code: 'CJ-02',
        name: 'Cancelled Jazz',
        venue: 'Studio A',
        startsAt: '2099-12-22T14:00:00.000Z'
      }
    });

    let listMode: 'mixed' | 'confirmedOnly' = 'mixed';
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            bookings: listMode === 'mixed' ? [confirmedA, cancelledB] : [confirmedA]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    renderBookings(fetchMock);

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    const allBtn = screen.getByRole('button', { name: /all \(2\)/i });
    const confirmedBtn = screen.getByRole('button', { name: /confirmed \(1\)/i });
    const cancelledBtn = screen.getByRole('button', { name: /cancelled \(1\)/i });

    expect(allBtn).toHaveAttribute('aria-pressed', 'true');
    expect(confirmedBtn).toHaveAttribute('aria-pressed', 'false');
    expect(cancelledBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(confirmedBtn);
    expect(confirmedBtn).toHaveAttribute('aria-pressed', 'true');
    expect(allBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    expect(screen.queryByText('Cancelled Jazz')).not.toBeInTheDocument();

    await user.click(cancelledBtn);
    expect(cancelledBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Midnight Quartet')).not.toBeInTheDocument();
    expect(screen.getByText('Cancelled Jazz')).toBeInTheDocument();

    await user.click(allBtn);
    expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    expect(screen.getByText('Cancelled Jazz')).toBeInTheDocument();

    listMode = 'confirmedOnly';
    renderBookings(fetchMock);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /cancelled \(0\)/i })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /cancelled \(0\)/i }));
    expect(screen.getByRole('heading', { name: /no cancelled bookings/i })).toBeInTheDocument();
    expect(screen.queryByText('No bookings yet')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /show all bookings/i }));
    expect(screen.getByRole('button', { name: /all \(1\)/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('copies booking reference and handles unavailable clipboard safely', async () => {
    const user = userEvent.setup();
    const booking = makeBooking({ id: 'b-copy-ref-99' });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ bookings: [booking] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    renderBookings(fetchMock);

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    const writeTextSpy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const copyBtn = screen.getByRole('button', { name: /copy reference/i });
    await user.click(copyBtn);

    expect(writeTextSpy).toHaveBeenCalledWith('b-copy-ref-99');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /copied reference/i })).toBeInTheDocument();
    });
    writeTextSpy.mockRestore();

    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    try {
      await user.click(screen.getByRole('button', { name: /copied reference|copy reference/i }));
      expect(screen.getByText('b-copy-ref-99')).toBeInTheDocument();
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, 'clipboard', originalClipboard);
      }
    }
  });

  it('renders valid dl semantics with only dt and dd inside each dl group and Copy reference in its own dd', async () => {
    const confirmed = makeBooking({ id: 'b-semantic-1' });
    const cancelled = makeBooking({
      id: 'b-semantic-2',
      status: 'cancelled',
      cancelledAt: '2026-12-10T11:00:00.000Z',
      event: {
        id: 'evt-2',
        code: 'CJ-02',
        name: 'Cancelled Jazz',
        venue: 'Studio A',
        startsAt: '2099-12-22T14:00:00.000Z'
      }
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ bookings: [confirmed, cancelled] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    renderBookings(fetchMock);

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(2);

    for (const article of articles) {
      const dl = article.querySelector('dl');
      expect(dl).not.toBeNull();

      for (const child of Array.from(dl!.children)) {
        if (child.tagName === 'DIV') {
          const childTags = Array.from(child.children).map((el) => el.tagName);
          expect(childTags.every((tag) => tag === 'DT' || tag === 'DD')).toBe(true);
          expect(childTags[0]).toBe('DT');
          expect(childTags.slice(1).every((tag) => tag === 'DD')).toBe(true);
        } else {
          expect(child.tagName === 'DT' || child.tagName === 'DD').toBe(true);
        }
      }

      const copyBtn = within(article).getByRole('button', { name: /copy reference/i });
      expect(copyBtn.closest('dl')).toBe(dl);
      expect(copyBtn.parentElement?.tagName).toBe('DD');
    }

    const firstCard = articles[0]!;
    const refTerm = within(firstCard).getByText('Booking reference');
    const refGroup = refTerm.parentElement!;
    const refDefinitions = Array.from(refGroup.querySelectorAll('dd'));
    expect(refDefinitions[0]?.textContent?.trim()).toBe('b-semantic-1');
  });
});
