import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import { CalendarIcon, MapPinIcon } from '../components/Icons.tsx';
import { ListSearch } from '../components/ListSearch.tsx';
import { TicketDate } from '../components/TicketDate.tsx';
import { ui } from '../components/ui.ts';
import { copyTextToClipboard } from '../lib/clipboard.ts';
import { formatLocalDateTime } from '../lib/datetime.ts';
import { formatInrFromMinor } from '../lib/money.ts';
import type { AdminBookingsResponse, BookingStatus, EventItem } from '../types/api.ts';

type StatusFilter = 'all' | BookingStatus;

interface EventOption {
  id: string;
  code: string;
  name: string;
}

export function AdminBookingsPage() {
  const { api, cachedEvents, setCachedEvents, announce } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedEventId = searchParams.get('eventId') ?? '';

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<AdminBookingsResponse | null>(null);
  const [catalogEvents, setCatalogEvents] = useState<EventItem[]>(() => cachedEvents ?? []);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [copiedBookingId, setCopiedBookingId] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualRefreshPendingRef = useRef(false);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) {
        globalThis.clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void api
      .listEvents({ signal: controller.signal })
      .then((events) => {
        if (!controller.signal.aborted) {
          setCatalogEvents(events);
          setCachedEvents(events);
        }
      })
      .catch(() => {
        // Optional enrichment for the event filter selector.
      });

    return () => {
      controller.abort();
    };
  }, [api, setCachedEvents]);

  const fetchBookings = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    setIsLoading(true);
    setLoadError(null);

    try {
      const next = await api.getAdminBookings(
        {
          eventId: selectedEventId || undefined,
          status: statusFilter === 'all' ? undefined : statusFilter
        },
        { signal: controller.signal }
      );

      if (controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }

      setData(next);
      if (manualRefreshPendingRef.current) {
        manualRefreshPendingRef.current = false;
        const msg = `Ticket sales updated: ${next.bookings.length} ${next.bookings.length === 1 ? 'purchase' : 'purchases'} loaded.`;
        announce(msg);
      }
    } catch (err) {
      if (
        controller.signal.aborted ||
        seq !== requestSeqRef.current ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }

      manualRefreshPendingRef.current = false;
      if (err instanceof ApiError || err instanceof UnknownOutcomeError) {
        setLoadError(err.message);
      } else {
        setLoadError('Unable to load ticket sales right now. Please try again.');
      }
    } finally {
      if (seq === requestSeqRef.current && !controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [announce, api, selectedEventId, statusFilter]);

  useEffect(() => {
    void fetchBookings();
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchBookings, refreshNonce]);

  const eventOptions = useMemo<EventOption[]>(() => {
    const byId = new Map<string, EventOption>();
    for (const evt of catalogEvents) {
      byId.set(evt.id, { id: evt.id, code: evt.code, name: evt.name });
    }
    for (const booking of data?.bookings ?? []) {
      if (!byId.has(booking.event.id)) {
        byId.set(booking.event.id, {
          id: booking.event.id,
          code: booking.event.code,
          name: booking.event.name
        });
      }
    }
    return Array.from(byId.values()).sort((a, b) => a.code.localeCompare(b.code));
  }, [catalogEvents, data?.bookings]);

  const query = search.trim().toLowerCase();
  const visibleBookings = useMemo(() => {
    const list = data?.bookings ?? [];
    if (!query) {
      return list;
    }
    return list.filter((booking) =>
      [
        booking.customerEmail,
        booking.id,
        booking.event.code,
        booking.event.name,
        booking.event.venue
      ].some((field) => field.toLowerCase().includes(query))
    );
  }, [data?.bookings, query]);

  // Event and status filters are server-side. Text search narrows that result locally.
  const summary = useMemo(() => {
    if (!data || !query) return data?.summary;
    const result = { confirmedBookings: 0, cancelledBookings: 0, confirmedTickets: 0, confirmedRevenueMinor: 0 };
    for (const booking of visibleBookings) {
      if (booking.status === 'confirmed') {
        result.confirmedBookings++;
        result.confirmedTickets += booking.tickets;
        result.confirmedRevenueMinor += booking.totalPriceMinor;
      } else {
        result.cancelledBookings++;
      }
    }
    return result;
  }, [data, query, visibleBookings]);

  const handleEventChange = (nextEventId: string) => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextEventId) {
      nextParams.set('eventId', nextEventId);
    } else {
      nextParams.delete('eventId');
    }
    setSearchParams(nextParams);
  };

  const handleRefresh = () => {
    manualRefreshPendingRef.current = true;
    announce('Refreshing ticket sales.');
    setRefreshNonce((n) => n + 1);
  };

  const handleClearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    if (selectedEventId) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('eventId');
      setSearchParams(nextParams);
    }
  };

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

  const hasActiveServerFilter = Boolean(selectedEventId) || statusFilter !== 'all';
  const hasAnyFilter = hasActiveServerFilter || query.length > 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className={ui.heading}>
        <div>
          <h1 className={ui.title}>Ticket sales</h1>
          <p className={ui.intro}>
            Find a buyer, check a booking reference or review booking totals by event.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/admin/events" className={ui.secondary}>
            Manage events
          </Link>
          <button
            type="button"
            onClick={handleRefresh}
            className={ui.primary}
          >
            Refresh
          </button>
        </div>
      </div>

      {isLoading && data === null ? (
        <div role="status" className={`${ui.card} p-8 text-center text-sm text-ink-2`}>
          Loading ticket sales…
        </div>
      ) : null}

      {isLoading && data !== null ? (
        <p role="status" className="text-xs font-semibold text-muted">
          Refreshing ticket sales…
        </p>
      ) : null}

      {loadError ? (
        <FeedbackBanner
          variant="error"
          action={
            <div className="flex flex-wrap items-center gap-2">
              {hasActiveServerFilter ? (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className={`${ui.secondary} min-h-9! px-3! py-1!`}
                >
                  Clear filters
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleRefresh}
                className={`${ui.danger} min-h-9! px-3! py-1!`}
              >
                Retry
              </button>
            </div>
          }
        >
          <span>{loadError}</span>
        </FeedbackBanner>
      ) : null}

      {data !== null && summary ? (
        <div className="space-y-5">
          <section
            aria-label="Sales summary"
            className="rounded-card bg-ink p-5 text-paper sm:px-8 sm:py-6"
          >
            <dl className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-[1fr_0.85fr_1.35fr_0.8fr] sm:divide-x sm:divide-paper/20 sm:[&>div+div]:pl-5">
              {(
                [
                  ['Confirmed bookings', summary.confirmedBookings.toLocaleString('en-IN')],
                  ['Tickets sold', summary.confirmedTickets.toLocaleString('en-IN')],
                  ['Confirmed value', formatInrFromMinor(summary.confirmedRevenueMinor)],
                  ['Cancelled', summary.cancelledBookings.toLocaleString('en-IN')]
                ] as const
              ).map(([label, amount]) => (
                <div key={label} className="grid min-w-0 content-start gap-2">
                  <dt className="text-xs text-paper-3 sm:text-sm">{label}</dt>
                  <dd className="text-xl leading-tight font-bold tracking-tight text-accent-soft tabular-nums wrap-anywhere sm:text-2xl lg:text-3xl">
                    {amount}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="grid grid-cols-1 items-center gap-3 border-b border-ink pb-5 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.3fr)_auto]">
            <div className="w-full min-w-0">
              <label htmlFor="admin-bookings-event-filter" className="sr-only">
                Filter by event
              </label>
              <select
                id="admin-bookings-event-filter"
                aria-label="Filter by event"
                value={selectedEventId}
                onChange={(event) => handleEventChange(event.currentTarget.value)}
                className={ui.input}
              >
                <option value="">All events</option>
                {selectedEventId && !eventOptions.some((evt) => evt.id === selectedEventId) ? (
                  <option value={selectedEventId}>Selected event</option>
                ) : null}
                {eventOptions.map((evt) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.code}: {evt.name}
                  </option>
                ))}
              </select>
            </div>

            <div
              role="group"
              aria-label="Filter purchases by status"
              className={ui.segmented}
            >
              {(
                [
                  ['all', 'All'],
                  ['confirmed', 'Confirmed'],
                  ['cancelled', 'Cancelled']
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                  className={`${statusFilter === value ? ui.primary : ui.secondary} px-3!`}
                >
                  {label}
                </button>
              ))}
            </div>

            <ListSearch
              label="Search purchases"
              placeholder="Buyer, reference or event"
              value={search}
              onChange={setSearch}
            />

            <p className="text-sm text-muted tabular-nums sm:text-right" role="status">
              Showing {visibleBookings.length} of {data.bookings.length}
            </p>
          </div>

          {!isLoading && data.bookings.length === 0 && !hasAnyFilter ? (
            <section className={ui.empty}>
              <h2 className="mx-auto font-display text-base font-bold text-ink">
                No ticket sales yet
              </h2>
              <p className="mt-1.5 text-sm text-ink-2">
                Confirmed and cancelled attendee purchases will appear here as tickets are booked.
              </p>
              <div className="mt-4">
                <Link to="/admin/events" className={ui.primary}>
                  Manage events
                </Link>
              </div>
            </section>
          ) : !isLoading && visibleBookings.length === 0 ? (
            <section className={ui.empty}>
              <h2 className="mx-auto font-display text-base font-bold text-ink">
                No matching ticket sales
              </h2>
              <p className="mt-1.5 text-sm text-ink-2">
                Adjust the event, status or search filters to view other purchases.
              </p>
              <div className="mt-4">
                <button type="button" onClick={handleClearFilters} className={ui.secondary}>
                  Clear filters
                </button>
              </div>
            </section>
          ) : (
            <div className="space-y-4">
              {visibleBookings.map((booking) => {
                const badgeClass =
                  booking.status === 'confirmed'
                    ? 'bg-accent-soft text-accent-soft-ink'
                    : 'border border-rule bg-paper-3 text-ink-2';

                return (
                  <article key={booking.id} className={`${ui.card} overflow-hidden wrap-anywhere`}>
                    <div className="grid grid-cols-[4.75rem_minmax(0,1fr)] sm:grid-cols-[7.5rem_minmax(0,1fr)_auto]">
                      <div
                        className={`grid place-items-center border-r border-dashed border-paper/40 py-5 ${
                          booking.status === 'confirmed'
                            ? 'bg-ink text-accent-soft'
                            : 'bg-paper-3 text-muted'
                        }`}
                      >
                        <TicketDate startsAt={booking.event.startsAt} />
                      </div>

                      <div className="min-w-0 space-y-2 p-4 sm:p-6">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`${ui.tag} border border-rule bg-paper font-outlier font-normal text-ink-2`}
                          >
                            {booking.event.code}
                          </span>
                          <span className={`${ui.tag} ${badgeClass}`}>
                            {booking.status === 'confirmed' ? 'Confirmed' : 'Cancelled'}
                          </span>
                        </div>

                        <h2 className={ui.itemTitle}>{booking.event.name}</h2>

                        <p className="text-sm text-ink-2 break-all">
                          Buyer:{' '}
                          <strong className="font-semibold text-ink">
                            {booking.customerEmail}
                          </strong>
                        </p>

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
                        <div className="text-left sm:text-right">
                          <p className="text-xs text-muted">{booking.status === 'cancelled' ? 'Original total' : 'Booking total'}</p>
                          <p className="font-display text-2xl font-bold tracking-tight text-ink tabular-nums">
                            {formatInrFromMinor(booking.totalPriceMinor)}
                          </p>
                        </div>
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
                        <dt className="text-muted">Unit price</dt>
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
    </div>
  );
}
