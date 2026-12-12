import { ListSearch } from '../components/ListSearch.tsx';
import { TicketDate } from '../components/TicketDate.tsx';
import { ui } from '../components/ui.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import { CalendarIcon, MapPinIcon, PlusIcon } from '../components/Icons.tsx';
import { AddSeatsDialog } from '../features/admin/AddSeatsDialog.tsx';
import { DeleteEventDialog } from '../features/admin/DeleteEventDialog.tsx';
import { useNow } from '../hooks/useNow.ts';
import { formatLocalDateTime, isEventUpcoming } from '../lib/datetime.ts';
import { formatInrFromMinor } from '../lib/money.ts';
import type { EventItem } from '../types/api.ts';

interface AdminLocationState {
  notice?: string;
}

export function AdminEventsPage() {
  const { api, setCachedEvents } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const routeNotice = (location.state as AdminLocationState | null)?.notice ?? null;

  const [search, setSearch] = useState('');
  const [soldOutOnly, setSoldOutOnly] = useState(false);
  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(routeNotice);
  const [addSeatsEventId, setAddSeatsEventId] = useState<string | null>(null);
  const [deleteEventId, setDeleteEventId] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (routeNotice) {
      setStatusNotice(routeNotice);
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [location.pathname, location.search, navigate, routeNotice]);

  const deadlines = useMemo(() => (events ?? []).map((e) => e.startsAt), [events]);
  const nowMs = useNow(deadlines);

  const fetchEvents = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    setIsLoading(true);
    setLoadError(null);

    try {
      const next = await api.listEvents({ signal: controller.signal });
      if (controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }
      setEvents(next);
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
        setLoadError('Unable to load events right now. Please try again.');
      }
    } finally {
      if (seq === requestSeqRef.current && !controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [api]);

  useEffect(() => {
    if (events !== null) {
      setCachedEvents(events);
    }
  }, [events, setCachedEvents]);

  useEffect(() => {
    void fetchEvents();
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchEvents, refreshNonce]);

  const addSeatsEvent = useMemo(
    () => (addSeatsEventId && events ? events.find((e) => e.id === addSeatsEventId) ?? null : null),
    [addSeatsEventId, events]
  );

  const deleteEvent = useMemo(
    () => (deleteEventId && events ? events.find((e) => e.id === deleteEventId) ?? null : null),
    [deleteEventId, events]
  );

  const handleSeatsUpdated = (updated: EventItem) => {
    setEvents((prev) =>
      prev ? prev.map((e) => (e.id === updated.id ? updated : e)) : prev
    );
    setStatusNotice(
      `Updated inventory for ${updated.name}: ${updated.seatsAvailable} of ${updated.capacity} seats available.`
    );
  };

  const handleEventDeleted = (eventId: string, eventName: string) => {
    setEvents((prev) => (prev ? prev.filter((e) => e.id !== eventId) : prev));
    setStatusNotice(`Deleted event ${eventName}.`);
  };

  const handleRefreshCatalogue = () => {
    setStatusNotice(null);
    setRefreshNonce((n) => n + 1);
  };

  const totals = useMemo(() => (events ?? []).reduce((sum, event) => ({
    capacity: sum.capacity + event.capacity,
    available: sum.available + event.seatsAvailable
  }), { capacity: 0, available: 0 }), [events]);

  const query = search.trim().toLowerCase();
  const visibleEvents = (events ?? []).filter((event) => {
    if (soldOutOnly && event.seatsAvailable > 0) return false;
    return !query || [event.name, event.venue, event.code].some((field) => field.toLowerCase().includes(query));
  });

  return (
    <div className="space-y-6">
      <div className={ui.heading}>
        <div>
          <h1 className={ui.title}>
            Manage events
          </h1>
          <p className={ui.intro}>
            Check capacity, update listings and find buyers for each event.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/admin/bookings" className={ui.secondary}>
            Ticket sales
          </Link>
          <Link to="/admin/events/new" className={ui.primary}>
            <PlusIcon className="h-4 w-4" />
            <span>New event</span>
          </Link>
        </div>
      </div>

      {statusNotice ? (
        <FeedbackBanner
          variant="success"
          action={
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="Dismiss notice"
              className={`${ui.secondary} px-3!`}
            >
              Dismiss
            </button>
          }
        >
          <span>{statusNotice}</span>
        </FeedbackBanner>
      ) : null}

      {isLoading && events === null ? (
        <div role="status" className={`${ui.card} p-8 text-center text-sm text-ink-2`}>
          Loading upcoming catalogue…
        </div>
      ) : null}

      {isLoading && events !== null ? (
        <p role="status" className="text-xs font-semibold text-muted">
          Refreshing upcoming catalogue…
        </p>
      ) : null}

      {loadError ? (
        <FeedbackBanner
          variant="error"
          action={
            <button
              type="button"
              onClick={handleRefreshCatalogue}
              className={`${ui.danger} px-3!`}
            >
              Retry
            </button>
          }
        >
          <span>{loadError}</span>
        </FeedbackBanner>
      ) : null}

      {!isLoading && !loadError && events !== null && events.length === 0 ? (
        <section className={ui.empty}>
          <h2 className="mx-auto font-display text-base font-bold text-ink">
            No upcoming events
          </h2>
          <p className="mt-1.5 text-sm text-ink-2">
            Create an event to open ticket sales in SeatCue.
          </p>
          <div className="mt-4">
            <Link to="/admin/events/new" className={ui.primary}>
              New event
            </Link>
          </div>
        </section>
      ) : null}

      {events !== null && events.length > 0 ? (
        <div>
          <section aria-label="Inventory overview" className="grid gap-5 rounded-card bg-ink p-5 text-paper sm:grid-cols-[1fr_1fr_1.3fr] sm:items-center sm:gap-8 sm:px-8 sm:py-6">
            <dl className="grid grid-cols-3 gap-3 wrap-anywhere sm:col-span-2 sm:gap-6 sm:divide-x sm:divide-paper/20 sm:[&>div+div]:pl-5">
              {([
                ['Events', events.length],
                ['Seats booked', totals.capacity - totals.available],
                ['Seats left', totals.available]
              ] as const).map(([label, amount]) => (
                <div key={label} className="grid content-start gap-2">
                  <dt className="text-xs text-paper-3 sm:text-sm">{label}</dt>
                  <dd className="text-2xl leading-tight font-bold tracking-tight text-accent-soft tabular-nums sm:text-3xl">
                    {amount.toLocaleString('en-IN')}
                  </dd>
                </div>
              ))}
            </dl>
            <div>
              <div className="mb-2 flex justify-between gap-2 text-sm">
                <span>Capacity booked</span>
                <strong className="tabular-nums">
                  {totals.capacity ? Math.round(100 * (totals.capacity - totals.available) / totals.capacity) : 0}%
                </strong>
              </div>
              <progress
                aria-label="Booked seats across all events"
                max={Math.max(1, totals.capacity)}
                value={totals.capacity - totals.available}
                className="block h-2.5 w-full overflow-hidden rounded-full bg-muted accent-accent-soft [&::-moz-progress-bar]:bg-accent-soft [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-accent-soft"
              />
              <p className="mt-2 text-xs text-paper-3">{totals.capacity.toLocaleString('en-IN')} seats in total</p>
            </div>
          </section>
          <div className="flex flex-wrap items-center gap-3 border-b border-ink py-5">
            <ListSearch label="Search events" placeholder="Event, venue or code" value={search} onChange={setSearch} />
            <button
              type="button"
              aria-pressed={soldOutOnly}
              className={soldOutOnly ? ui.primary : ui.secondary}
              onClick={() => setSoldOutOnly((active) => !active)}
            >
              Sold out only
            </button>
            <p className="ml-auto text-sm text-muted tabular-nums" role="status">
              Showing {visibleEvents.length} of {events.length}
            </p>
          </div>
          {!visibleEvents.length ? (
            <section className={`${ui.empty} mt-5`}>
              <h2 className="font-bold">No matching events</h2>
              <button
                type="button"
                className={`${ui.link} mt-4`}
                onClick={() => { setSearch(''); setSoldOutOnly(false); }}
              >
                Clear filters
              </button>
            </section>
          ) : null}
          {visibleEvents.map((evt) => {
            const upcoming = isEventUpcoming(evt.startsAt, nowMs);
            return (
              <article key={evt.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-4 border-b border-rule py-6 wrap-anywhere lg:items-center lg:gap-x-6">
                <div className="rounded-control bg-accent-soft py-3 text-accent-soft-ink sm:px-3">
                  <TicketDate startsAt={evt.startsAt} />
                </div>
                <div className="contents lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-6">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`${ui.tag} border border-rule bg-paper font-outlier font-normal text-ink-2`}>
                        {evt.code}
                      </span>
                      <span className={`${ui.tag} border border-rule bg-paper-2 text-ink-2`}>
                        {evt.category.charAt(0).toUpperCase() + evt.category.slice(1)}
                      </span>
                      {upcoming && evt.seatsAvailable === 0 ? (
                        <span className={`${ui.tag} bg-warning-soft text-warning-soft-ink`}>Sold out</span>
                      ) : null}
                      {!upcoming ? (
                        <span className={`${ui.tag} border border-rule bg-paper-3 text-ink-2`}>
                          Started
                        </span>
                      ) : null}
                    </div>

                    <h2 className={ui.itemTitle}>
                      {evt.name}
                    </h2>

                    <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-2">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPinIcon className="h-4 w-4 shrink-0 text-muted" />
                        <span>{evt.venue}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <CalendarIcon className="h-4 w-4 shrink-0 text-muted" />
                        <span>{formatLocalDateTime(evt.startsAt)}</span>
                      </span>
                    </div>
                  </div>

                  <div className="col-span-full flex flex-col gap-4 md:flex-row md:items-center md:justify-between lg:col-auto lg:flex-col lg:items-end xl:flex-row xl:items-center xl:gap-6">
                    <div className="grid grid-cols-2 gap-5 sm:grid-cols-[8rem_9rem]">
                      <div>
                        <p className="text-xs text-muted">Price</p>
                        <p className="text-base font-semibold text-ink tabular-nums">
                          {formatInrFromMinor(evt.ticketPriceMinor)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted">Seats available</p>
                        <p className="text-sm font-semibold text-ink tabular-nums">
                          {evt.seatsAvailable} / {evt.capacity} seats
                        </p>
                        <meter
                          className="block h-2 w-full appearance-none overflow-hidden rounded-full bg-paper-3 [&::-moz-meter-bar]:bg-accent [&::-webkit-meter-bar]:border-0 [&::-webkit-meter-bar]:bg-paper-3 [&::-webkit-meter-optimum-value]:bg-accent"
                          aria-label="Seats available"
                          value={evt.seatsAvailable}
                          max={Math.max(evt.capacity, 1)}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                      <Link
                        to={`/admin/bookings?eventId=${encodeURIComponent(evt.id)}`}
                        className={`${ui.secondary} px-3!`}
                      >
                        View buyers
                      </Link>
                      <Link
                        to={`/admin/events/${evt.id}/edit`}
                        state={{ event: evt }}
                        className={`${ui.secondary} px-3!`}
                      >
                        Edit
                      </Link>
                      <button
                        type="button"
                        disabled={!upcoming}
                        onClick={() => setAddSeatsEventId(evt.id)}
                        className={`${ui.primary} px-3!`}
                      >
                        Add seats
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteEventId(evt.id)}
                        className={`${ui.danger} px-3!`}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      <AddSeatsDialog
        event={addSeatsEvent}
        onClose={() => setAddSeatsEventId(null)}
        onUpdated={handleSeatsUpdated}
        onRefreshCatalogue={handleRefreshCatalogue}
      />

      <DeleteEventDialog
        event={deleteEvent}
        onClose={() => setDeleteEventId(null)}
        onDeleted={handleEventDeleted}
      />
    </div>
  );
}
