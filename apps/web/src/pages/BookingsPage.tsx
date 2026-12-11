import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { AlertIcon, CalendarIcon, CheckCircleIcon, MapPinIcon } from '../components/Icons.tsx';
import { CancelBookingDialog } from '../features/bookings/CancelBookingDialog.tsx';
import { useNow } from '../hooks/useNow.ts';
import { formatLocalDateTime, isEventUpcoming } from '../lib/datetime.ts';
import { formatInrFromMinor } from '../lib/money.ts';
import type { BookingItem, CancelBookingResponse } from '../types/api.ts';

export function BookingsPage() {
  const { api, cachedBookings, setCachedBookings } = useAuth();
  const [bookings, setBookings] = useState<BookingItem[] | null>(cachedBookings);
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
      setCachedBookings(next);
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
  }, [api, setCachedBookings]);

  useEffect(() => {
    void fetchBookings();
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchBookings, refreshNonce]);

  const handleCancelled = (response: CancelBookingResponse) => {
    setBookings((prev) => {
      if (!prev) return prev;
      const updated = prev.map((item) =>
        item.id === response.booking.id ? response.booking : item
      );
      setCachedBookings(updated);
      return updated;
    });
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-medium tracking-tight text-stone-900 sm:text-3xl">
            My Bookings
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Review confirmed receipts, past attendance, and cancel eligible upcoming bookings.
          </p>
        </div>
        <Link
          to="/events"
          className="inline-flex min-h-10 items-center justify-center rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
        >
          Browse events
        </Link>
      </div>

      {statusNotice ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <CheckCircleIcon className="mt-0.5 shrink-0 text-emerald-700" />
          <span>{statusNotice}</span>
        </div>
      ) : null}

      {isLoading && bookings === null ? (
        <div
          role="status"
          className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600"
        >
          Loading your bookings...
        </div>
      ) : null}

      {isLoading && bookings !== null ? (
        <p role="status" className="text-xs font-medium text-stone-600">
          Refreshing bookings...
        </p>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertIcon className="mt-0.5 shrink-0 text-red-700" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="inline-flex min-h-9 items-center justify-center rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-900 transition-colors hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
          >
            Retry
          </button>
        </div>
      ) : null}

      {!isLoading && !loadError && bookings !== null && bookings.length === 0 ? (
        <section className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
          <h2 className="text-base font-medium text-stone-900">No bookings yet</h2>
          <p className="mt-1.5 text-sm text-stone-600">
            Find an upcoming performance and reserve tickets to see your receipts here.
          </p>
          <div className="mt-4">
            <Link
              to="/events"
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              Explore upcoming events
            </Link>
          </div>
        </section>
      ) : null}

      {bookings !== null && bookings.length > 0 ? (
        <div className="space-y-4">
          {bookings.map((booking) => {
            const isUpcoming = isEventUpcoming(booking.event.startsAt, nowMs);
            const canCancel = booking.status === 'confirmed' && isUpcoming;

            const badgeClass =
              booking.status === 'confirmed'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-stone-300 bg-stone-100 text-stone-700';

            return (
              <article
                key={booking.id}
                className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded border border-stone-200 px-2 py-0.5 font-mono text-xs text-stone-600">
                        {booking.event.code}
                      </span>
                      <span className={`rounded border px-2 py-0.5 text-xs font-medium ${badgeClass}`}>
                        {booking.status === 'confirmed' ? 'Confirmed' : 'Cancelled'}
                      </span>
                      {!isUpcoming ? (
                        <span className="rounded border border-stone-200 bg-stone-50 px-2 py-0.5 text-xs text-stone-600">
                          Past event
                        </span>
                      ) : null}
                    </div>

                    <h2 className="text-lg font-medium text-stone-900">{booking.event.name}</h2>

                    <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-stone-600">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPinIcon className="h-4 w-4 shrink-0 text-stone-500" />
                        <span>{booking.event.venue}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <CalendarIcon className="h-4 w-4 shrink-0 text-stone-500" />
                        <span>{formatLocalDateTime(booking.event.startsAt)}</span>
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
                    <div className="text-left md:text-right">
                      <p className="text-xs text-stone-500">Saved total paid</p>
                      <p className="text-xl font-semibold text-stone-900 tabular-nums">
                        {formatInrFromMinor(booking.totalPriceMinor)}
                      </p>
                    </div>
                    {canCancel ? (
                      <button
                        type="button"
                        onClick={() => setSelectedBookingId(booking.id)}
                        className="inline-flex min-h-10 items-center justify-center rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-800 transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                      >
                        Cancel booking
                      </button>
                    ) : (
                      <p className="text-xs text-stone-500">
                        {booking.status === 'cancelled'
                          ? 'Cancelled — seats restored'
                          : 'Cancellation closed — event has started'}
                      </p>
                    )}
                  </div>
                </div>

                <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-stone-200 pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-stone-500">Quantity</dt>
                    <dd className="mt-0.5 font-medium text-stone-800 tabular-nums">
                      {booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-stone-500">Booked unit price</dt>
                    <dd className="mt-0.5 font-medium text-stone-800 tabular-nums">
                      {formatInrFromMinor(booking.unitPriceMinor)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-stone-500">Booked at</dt>
                    <dd className="mt-0.5 font-medium text-stone-800 tabular-nums">
                      {formatLocalDateTime(booking.bookedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-stone-500">
                      {booking.cancelledAt ? 'Cancelled at' : 'Booking reference'}
                    </dt>
                    <dd className="mt-0.5 break-all font-mono text-stone-700 tabular-nums">
                      {booking.cancelledAt
                        ? formatLocalDateTime(booking.cancelledAt)
                        : booking.id}
                    </dd>
                  </div>
                </dl>
              </article>
            );
          })}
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
