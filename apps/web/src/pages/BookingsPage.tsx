import { ListSearch } from '../components/ListSearch.tsx';
import { BookingReceipt } from '../features/bookings/BookingReceipt.tsx';
import { ui } from '../components/ui.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import { CalendarIcon, TicketIcon } from '../components/Icons.tsx';
import { CancelBookingDialog } from '../features/bookings/CancelBookingDialog.tsx';
import { useNow } from '../hooks/useNow.ts';
import { useBookingReference } from '../hooks/useBookingReference.ts';
import { isEventUpcoming } from '../lib/datetime.ts';
import type { BookingItem, CancelBookingResponse } from '../types/api.ts';

type BookingStatusFilter = 'upcoming' | 'all' | 'confirmed' | 'cancelled';

export function BookingsPage() {
  const { api, cachedBookings, setCachedBookings, announce } = useAuth();
  const [bookings, setBookings] = useState<BookingItem[] | null>(cachedBookings);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<BookingStatusFilter>('all');
  const { copiedBookingId, handleCopyReference } = useBookingReference(announce);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const deadlines = useMemo(
    () =>
      (bookings ?? [])
        .filter((b) => b.status === 'confirmed')
        .map((b) => b.event.startsAt),
    [bookings]
  );
  const nowMs = useNow(deadlines);

  const fetchBookings = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    setIsLoading(true);
    setLoadError(null);

    try {
      const next = await api.getMyBookings({ signal: controller.signal });
      if (controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }
      setBookings(next);
    } catch (err) {
      if (
        controller.signal.aborted ||
        seq !== requestSeqRef.current ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }

      if (err instanceof ApiError || err instanceof UnknownOutcomeError) {
        setLoadError(err.message);
      } else {
        setLoadError('Unable to load your bookings right now. Please try again.');
      }
    } finally {
      if (seq === requestSeqRef.current && !controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [api]);

  useEffect(() => {
    if (bookings !== null) {
      setCachedBookings(bookings);
    }
  }, [bookings, setCachedBookings]);

  useEffect(() => {
    void fetchBookings();
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchBookings, refreshNonce]);

  const handleCancelled = (response: CancelBookingResponse) => {
    setBookings((prev) =>
      prev
        ? prev.map((item) =>
            item.id === response.booking.id ? response.booking : item
          )
        : prev
    );
    setStatusNotice(
      `Booking cancelled for ${response.booking.event.name}. ${response.seatsAvailable} ${response.seatsAvailable === 1 ? 'seat is' : 'seats are'} now available.`
    );
  };

  const selectedBooking = useMemo(
    () =>
      selectedBookingId && bookings
        ? bookings.find((b) => b.id === selectedBookingId) ?? null
        : null,
    [bookings, selectedBookingId]
  );

  const upcomingBookings = useMemo(() => (bookings ?? [])
    .filter((booking) => booking.status === 'confirmed' && isEventUpcoming(booking.event.startsAt, nowMs))
    .sort((a, b) => Date.parse(a.event.startsAt) - Date.parse(b.event.startsAt)), [bookings, nowMs]);

  const confirmed = bookings?.filter((booking) => booking.status === 'confirmed').length ?? 0;
  const query = search.trim().toLowerCase();
  const source = statusFilter === 'upcoming' ? upcomingBookings : bookings ?? [];
  const filteredBookings = source.filter((booking) => {
    if (statusFilter !== 'all' && statusFilter !== 'upcoming' && booking.status !== statusFilter) return false;
    const { name, venue, code } = booking.event;
    return !query || [booking.id, name, venue, code].some((field) => field.toLowerCase().includes(query));
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:pt-2">
        <h1 className={ui.title}>My Bookings</h1>
        <Link to="/events" className={`${ui.primary} max-sm:w-full`}>
          <CalendarIcon className="size-4" /> Browse events
        </Link>
      </div>

      {statusNotice ? (
        <FeedbackBanner variant="success">
          <span>{statusNotice}</span>
        </FeedbackBanner>
      ) : null}

      {isLoading && bookings === null ? (
        <div role="status" className={`${ui.card} p-8 text-center text-sm text-ink-2`}>
          Loading your bookings…
        </div>
      ) : null}

      {isLoading && bookings !== null ? (
        <p role="status" className="text-xs font-semibold text-muted">
          Refreshing bookings…
        </p>
      ) : null}

      {loadError ? (
        <FeedbackBanner
          variant="error"
          action={
            <button
              type="button"
              onClick={() => setRefreshNonce((n) => n + 1)}
              className={`${ui.danger} min-h-9! px-3! py-1!`}
            >
              Retry
            </button>
          }
        >
          <span>{loadError}</span>
        </FeedbackBanner>
      ) : null}

      {!isLoading && !loadError && bookings !== null && bookings.length === 0 ? (
        <section className={ui.empty}>
          <TicketIcon className="mx-auto mb-5 size-12 -rotate-12 text-accent" />
          <h2 className="mx-auto font-display text-base font-bold text-ink">
            No bookings yet
          </h2>
          <p className="mt-1.5 text-sm text-ink-2">
            Find an upcoming performance and reserve tickets to see your receipts here.
          </p>
          <div className="mt-4">
            <Link to="/events" className={ui.primary}>
              Explore upcoming events
            </Link>
          </div>
        </section>
      ) : null}

      {bookings !== null && bookings.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-y border-rule py-4">
            <div role="group" aria-label="Filter bookings by status" className={`${ui.segmented} max-sm:grid max-sm:w-full max-sm:grid-cols-2`}>
              {([
                ['all', 'All', bookings.length],
                ['upcoming', 'Upcoming', upcomingBookings.length],
                ['confirmed', 'Confirmed', confirmed],
                ['cancelled', 'Cancelled', bookings.length - confirmed]
              ] as const).map(([value, label, count]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                  className={statusFilter === value ? ui.primary : ui.secondary}
                >
                  {label} ({count})
                </button>
              ))}
            </div>
            <ListSearch
              label="Search bookings"
              placeholder="Event, venue or reference"
              value={search}
              onChange={setSearch}
            />
          </div>

          {filteredBookings.length === 0 && query ? (
            <section className={ui.empty}>
              <h2 className="font-bold">No matching bookings</h2>
              <button type="button" className={`${ui.link} mt-4`} onClick={() => setSearch('')}>
                Clear search
              </button>
            </section>
          ) : filteredBookings.length === 0 ? (
            <section className={ui.empty}>
              <h2 className="mx-auto font-display text-base font-bold text-ink">
                {`No ${statusFilter} bookings`}
              </h2>
              <p className="mt-1.5 text-sm text-ink-2">
                Switch back to All bookings to view every receipt in your history.
              </p>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={ui.secondary}
                >
                  Show all bookings
                </button>
              </div>
            </section>
          ) : (
            <div className="space-y-4">
              {filteredBookings.map((booking) => (
                <BookingReceipt
                  key={booking.id}
                  view="customer"
                  booking={booking}
                  upcoming={isEventUpcoming(booking.event.startsAt, nowMs)}
                  onCancel={setSelectedBookingId}
                  copied={copiedBookingId === booking.id}
                  onCopy={handleCopyReference}
                />
              ))}
            </div>
          )}
        </div>
      ) : null}

      <CancelBookingDialog
        booking={selectedBooking}
        onClose={() => setSelectedBookingId(null)}
        onCancelled={handleCancelled}
        onRefreshBookings={() => {
          setRefreshNonce((n) => n + 1);
        }}
      />
    </div>
  );
}
