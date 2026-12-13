import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import { CalendarIcon, TicketIcon } from '../components/Icons.tsx';
import { ListSearch } from '../components/ListSearch.tsx';
import { RefundQueue } from '../features/admin/RefundQueue.tsx';
import { BookingReceipt } from '../features/bookings/BookingReceipt.tsx';
import { ui } from '../components/ui.ts';
import { PageHeading } from '../components/PageHeading.tsx';
import { useBookingReference } from '../hooks/useBookingReference.ts';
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
  const [order, setOrder] = useState('newest');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<AdminBookingsResponse | null>(null);
  const [catalogEvents, setCatalogEvents] = useState<EventItem[]>(() => cachedEvents ?? []);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showRefunds, setShowRefunds] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const { copiedBookingId, handleCopyReference } = useBookingReference(announce);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const manualRefreshPendingRef = useRef(false);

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
    const matches = list.filter((booking) => !query ||
      [
        booking.customerEmail,
        booking.id,
        booking.event.code,
        booking.event.name,
        booking.event.venue
      ].some((field) => field.toLowerCase().includes(query))
    );
    return matches.sort((a, b) => order === 'total'
      ? b.totalPriceMinor - a.totalPriceMinor
      : Date.parse(b.bookedAt) - Date.parse(a.bookedAt));
  }, [data?.bookings, query, order]);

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

  const hasActiveServerFilter = Boolean(selectedEventId) || statusFilter !== 'all';
  const hasAnyFilter = hasActiveServerFilter || query.length > 0;

  return (
    <div className="space-y-6">
      <PageHeading title="Ticket sales">
        <button type="button" className={ui.secondary} aria-expanded={showRefunds}
          onClick={() => setShowRefunds(open => !open)}>
          {showRefunds ? 'Hide refunds' : 'Refunds'}
        </button>
        <Link to="/admin/events" className={ui.secondary}>
          <CalendarIcon className="size-4" /> Manage events
        </Link>
        <button
          type="button"
          onClick={handleRefresh}
          className={ui.primary}
        >
          <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M17 9a7 7 0 1 0-1 5M17 3v6h-6" /></svg>
          Refresh
        </button>
      </PageHeading>
      {showRefunds && <RefundQueue />}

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
            className="rounded-card bg-ink px-4 py-5 text-paper sm:px-7 sm:py-6"
          >
            <dl className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-[1.35fr_1fr_0.85fr_0.8fr] sm:divide-x sm:divide-paper/20 sm:[&>div+div]:pl-5">
              {(
                [
                  ['Confirmed value', formatInrFromMinor(summary.confirmedRevenueMinor)],
                  ['Confirmed bookings', summary.confirmedBookings.toLocaleString('en-IN')],
                  ['Tickets sold', summary.confirmedTickets.toLocaleString('en-IN')],
                  ['Cancelled', summary.cancelledBookings.toLocaleString('en-IN')]
                ] as const
              ).map(([label, amount]) => (
                <div key={label} className="grid min-w-0 content-start gap-2">
                  <dt className="flex items-center gap-2 text-xs text-paper-3 sm:text-sm">
                    {label === 'Tickets sold' && <TicketIcon className="size-4" />}{label}
                  </dt>
                  <dd className={`text-xl leading-tight font-bold tracking-tight tabular-nums wrap-anywhere sm:text-2xl lg:text-3xl ${label === 'Confirmed value' ? 'text-accent-soft' : 'text-paper'}`}>
                    {amount}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.1fr)_auto] max-sm:[&>label]:col-span-full [&>label]:max-w-none">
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
              className={`${ui.segmented} max-lg:row-start-1 max-sm:col-span-full`}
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

            <select className={`${ui.input} max-sm:col-start-2 max-sm:row-start-2 max-sm:text-sm`} aria-label="Sort purchases" value={order} onChange={(e) => setOrder(e.target.value)}>
              <option value="newest">Newest first</option>
              <option value="total">Highest total</option>
            </select>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-rule pt-4 text-sm font-semibold">
            <p className="tabular-nums" role="status">
              Showing {visibleBookings.length} of {data.bookings.length} {data.bookings.length === 1 ? 'purchase' : 'purchases'}
            </p>
            {hasAnyFilter && visibleBookings.length > 0 && (
              <button type="button" onClick={handleClearFilters} className={ui.link}>Clear filters</button>
            )}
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
                  <CalendarIcon className="size-4" /> Manage events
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
            <div className="space-y-3">
              {visibleBookings.map((booking) => (
                <BookingReceipt
                  key={booking.id}
                  view="sales"
                  booking={booking}
                  copied={copiedBookingId === booking.id}
                  onCopy={handleCopyReference}
                />
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
