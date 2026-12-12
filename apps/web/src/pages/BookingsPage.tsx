import { ListSearch } from '../components/ListSearch.tsx';
import { TicketDate } from '../components/TicketDate.tsx';
import { ui } from '../components/ui.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import { CalendarIcon, MapPinIcon, TicketIcon } from '../components/Icons.tsx';
import { CancelBookingDialog } from '../features/bookings/CancelBookingDialog.tsx';
import { useNow } from '../hooks/useNow.ts';
import { copyTextToClipboard } from '../lib/clipboard.ts';
import { formatLocalDateTime, isEventUpcoming } from '../lib/datetime.ts';
import { formatInrFromMinor } from '../lib/money.ts';
import type { BookingItem, CancelBookingResponse } from '../types/api.ts';

type BookingStatusFilter = 'all' | 'confirmed' | 'cancelled';

export function BookingsPage() {
  const { api, cachedBookings, setCachedBookings, announce } = useAuth();
  const [bookings, setBookings] = useState<BookingItem[] | null>(cachedBookings);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<BookingStatusFilter>('all');
  const [copiedBookingId, setCopiedBookingId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) {
        globalThis.clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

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

  const statusCounts = useMemo(() => {
    const list = bookings ?? [];
    const confirmed = list.filter((b) => b.status === 'confirmed').length;
    const cancelled = list.filter((b) => b.status === 'cancelled').length;
    return {
      all: list.length,
      confirmed,
      cancelled
    };
  }, [bookings]);

  const query = search.trim().toLowerCase();
  const filteredBookings = useMemo(() => bookings?.filter((booking) => {
    if (statusFilter !== 'all' && booking.status !== statusFilter) return false;
    const { name, venue, code } = booking.event;
    return !query || [booking.id, name, venue, code].some((field) => field.toLowerCase().includes(query));
  }) ?? null, [bookings, statusFilter, query]);

  const handleCopyReference = async (bookingId: string) => {
    const copied = await copyTextToClipboard(bookingId);
    if (copyTimeoutRef.current !== null) {
      globalThis.clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = null;
    }
    if (copied) {
      setCopiedBookingId(bookingId);
      announce(`Copied booking reference ${bookingId}.`);
      copyTimeoutRef.current = globalThis.setTimeout(() => {
        setCopiedBookingId((current) => (current === bookingId ? null : current));
        copyTimeoutRef.current = null;
      }, 3000);
    } else {
      setCopiedBookingId(null);
      announce('Unable to copy booking reference in this browser.');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className={ui.heading}>
        <div>
          <h1 className={ui.title}>
            My Bookings
          </h1>
          <p className={ui.intro}>
            View your receipts or cancel before an event starts.
          </p>
        </div>
        <Link to="/events" className={ui.primary}>
          Browse events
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
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div
              role="group"
              aria-label="Filter bookings by status"
              className={ui.segmented}
            >
              <button
                type="button"
                aria-pressed={statusFilter === 'all'}
                onClick={() => setStatusFilter('all')}
                className={`${statusFilter === 'all' ? ui.primary : ui.secondary} px-3! tabular-nums`}
              >
                All ({statusCounts.all})
              </button>
              <button
                type="button"
                aria-pressed={statusFilter === 'confirmed'}
                onClick={() => setStatusFilter('confirmed')}
                className={`${statusFilter === 'confirmed' ? ui.primary : ui.secondary} px-3! tabular-nums`}
              >
                Confirmed ({statusCounts.confirmed})
              </button>
              <button
                type="button"
                aria-pressed={statusFilter === 'cancelled'}
                onClick={() => setStatusFilter('cancelled')}
                className={`${statusFilter === 'cancelled' ? ui.primary : ui.secondary} px-3! tabular-nums`}
              >
                Cancelled ({statusCounts.cancelled})
              </button>
            </div>
            <ListSearch
              label="Search bookings"
              placeholder="Event, venue or booking reference"
              value={search}
              onChange={setSearch}
            />
          </div>

          {filteredBookings !== null && filteredBookings.length === 0 && query ? (
            <section className={ui.empty}>
              <h2 className="font-bold">No matching bookings</h2>
              <button type="button" className={`${ui.link} mt-4`} onClick={() => setSearch('')}>
                Clear search
              </button>
            </section>
          ) : filteredBookings !== null && filteredBookings.length === 0 ? (
            <section className={ui.empty}>
              <h2 className="mx-auto font-display text-base font-bold text-ink">
                {statusFilter === 'confirmed' ? 'No confirmed bookings' : 'No cancelled bookings'}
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
              {(filteredBookings ?? []).map((booking) => {
                const isUpcoming = isEventUpcoming(booking.event.startsAt, nowMs);
                const canCancel = booking.status === 'confirmed' && isUpcoming;

                const badgeClass =
                  booking.status === 'confirmed'
                    ? 'bg-accent-soft text-accent-soft-ink'
                    : 'border border-rule bg-paper-3 text-ink-2';

                return (
                  <article key={booking.id} className={`${ui.card} overflow-hidden wrap-anywhere focus-within:border-accent`}>
                    <div className="grid grid-cols-[4.75rem_minmax(0,1fr)] sm:grid-cols-[7.5rem_minmax(0,1fr)_auto]">
                      <div className={`grid place-items-center border-r border-dashed border-paper/40 py-5 ${canCancel ? 'bg-ink text-accent-soft' : 'bg-paper-3 text-muted'}`}>
                        <TicketDate startsAt={booking.event.startsAt} />
                      </div>
                      <div className="min-w-0 space-y-3 p-4 sm:p-6">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`${ui.tag} border border-rule bg-paper font-outlier font-normal text-ink-2`}>
                            {booking.event.code}
                          </span>
                          <span className={`${ui.tag} ${badgeClass}`}>
                            {booking.status === 'confirmed' ? 'Confirmed' : 'Cancelled'}
                          </span>
                          {!isUpcoming ? (
                            <span className={`${ui.tag} border border-rule bg-paper-2 text-muted`}>
                              Past event
                            </span>
                          ) : null}
                        </div>

                        <h2 className={ui.itemTitle}>
                          {booking.event.name}
                        </h2>

                        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-2">
                          <span className="inline-flex items-center gap-1.5">
                            <MapPinIcon className="h-4 w-4 shrink-0 text-muted" />
                            <span>{booking.event.venue}</span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 tabular-nums">
                            <CalendarIcon className="h-4 w-4 shrink-0 text-muted" />
                            <span>{formatLocalDateTime(booking.event.startsAt)}</span>
                          </span>
                        </div>
                      </div>

                      <div className="col-span-full flex flex-wrap items-center justify-between gap-3 bg-paper-2 px-4 py-3 sm:col-auto sm:flex-col sm:items-end sm:justify-center sm:border-l sm:border-dashed sm:border-rule sm:px-6">
                        <div className="text-left md:text-right">
                          <p className="text-xs text-muted">{booking.status === 'cancelled' ? 'Original total' : 'Booking total'}</p>
                          <p className="font-display text-2xl font-bold tracking-tight text-ink tabular-nums">
                            {formatInrFromMinor(booking.totalPriceMinor)}
                          </p>
                        </div>
                        {canCancel ? (
                          <button
                            type="button"
                            onClick={() => setSelectedBookingId(booking.id)}
                            className={ui.danger}
                          >
                            Cancel booking
                          </button>
                        ) : (
                          <p className="text-xs text-muted">
                            {booking.status === 'cancelled'
                              ? 'Cancelled — seats restored'
                              : 'Cancellation closed: event has started.'}
                          </p>
                        )}
                      </div>
                    </div>

                    <dl className="grid grid-cols-2 gap-4 border-t border-dashed border-rule bg-paper p-4 text-sm sm:px-6 sm:py-5 lg:grid-cols-[0.8fr_1fr_1.7fr_2fr]">
                      <div>
                        <dt className="text-muted">Quantity</dt>
                        <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                          {booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">Booked unit price</dt>
                        <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                          {formatInrFromMinor(booking.unitPriceMinor)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">Booked at</dt>
                        <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                          {formatLocalDateTime(booking.bookedAt)}
                        </dd>
                      </div>
                      {booking.cancelledAt ? (
                        <div>
                          <dt className="text-muted">Cancelled at</dt>
                          <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                            {formatLocalDateTime(booking.cancelledAt)}
                          </dd>
                        </div>
                      ) : null}
                      <div className={booking.cancelledAt ? 'col-span-full' : 'col-span-full lg:col-auto'}>
                        <dt className="text-muted">Booking reference</dt>
                        <dd className="mt-1 break-all font-outlier text-xs text-ink-2 tabular-nums">
                          {booking.id}
                        </dd>
                        <dd className="mt-2">
                          <button
                            type="button"
                            onClick={() => void handleCopyReference(booking.id)}
                            className={`${ui.link} min-h-8 text-sm`}
                          >
                            {copiedBookingId === booking.id ? 'Copied reference' : 'Copy reference'}
                          </button>
                        </dd>
                      </div>
                    </dl>
                  </article>
                );
              })}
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
