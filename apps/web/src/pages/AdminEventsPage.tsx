import { ListSearch } from '../components/ListSearch.tsx';
import { TicketDate } from '../components/TicketDate.tsx';
import { ui } from '../components/ui.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import { CalendarIcon, MapPinIcon, PlusIcon, TicketIcon } from '../components/Icons.tsx';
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
  const [order, setOrder] = useState('soonest');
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
  }).sort((a, b) => order === 'remaining'
    ? a.seatsAvailable - b.seatsAvailable
    : Date.parse(a.startsAt) - Date.parse(b.startsAt));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:pt-2">
        <h1 className={ui.title}>Manage events</h1>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>*]:grow max-sm:[&>*]:px-2!">
          <Link to="/admin/bookings" className={ui.secondary}>
            <TicketIcon className="size-5" /> Ticket sales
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
                  <dd className="text-2xl leading-tight font-bold tracking-tight text-paper tabular-nums sm:text-3xl">
                    {amount.toLocaleString('en-IN')}
                  </dd>
                </div>
              ))}
            </dl>
            <div>
              <div className="mb-2 flex justify-between gap-2 text-sm text-accent-soft">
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
          <div className="flex flex-wrap items-center gap-3 py-5">
            <ListSearch label="Search events" placeholder="Event, venue or code" value={search} onChange={setSearch} />
            <select
              aria-label="Sort events"
              value={order}
              onChange={(e) => setOrder(e.target.value)}
              className={`${ui.input} w-auto! max-sm:min-w-0 max-sm:flex-1 max-sm:px-2! max-sm:text-sm`}
            >
              <option value="soonest">Soonest first</option>
              <option value="remaining">Fewest seats left</option>
            </select>
            <button
              type="button"
              aria-pressed={soldOutOnly}
              className={`${soldOutOnly ? ui.primary : ui.secondary} max-sm:px-2!`}
              onClick={() => setSoldOutOnly((active) => !active)}
            >
              Sold out only
            </button>
            <p className="text-sm font-semibold tabular-nums max-sm:w-full sm:ml-auto" role="status">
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
          <div className="space-y-3">
            {visibleEvents.map((evt) => {
              const upcoming = isEventUpcoming(evt.startsAt, nowMs);
              const soldOut = evt.seatsAvailable === 0;
              return (
                <article key={evt.id} className={`${ui.card} grid min-w-0 items-center gap-4 p-4 wrap-anywhere transition-colors focus-within:border-accent hover:border-accent sm:p-5 md:grid-cols-[minmax(0,1fr)_16rem] xl:grid-cols-[minmax(0,1fr)_18rem_auto] xl:gap-6`}>
                  <div className="flex min-w-0 items-center gap-4">
                    <div className={`rounded-control py-3 sm:px-2 ${soldOut ? 'bg-warning-soft text-warning-soft-ink' : 'bg-accent-soft text-accent-soft-ink'}`}>
                      <TicketDate startsAt={evt.startsAt} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-accent">{evt.category.charAt(0).toUpperCase() + evt.category.slice(1)}</span>
                        <span className="font-outlier text-xs text-muted">{evt.code}</span>
                        {upcoming && soldOut && <span className={`${ui.tag} bg-warning-soft text-warning-soft-ink`}>Sold out</span>}
                        {!upcoming && <span className={`${ui.tag} bg-paper-3 text-ink-2`}>Started</span>}
                      </div>
                      <h2 className={`${ui.itemTitle} mt-1.5`}>{evt.name}</h2>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-accent">
                        <span className="flex items-start gap-1.5"><MapPinIcon />{evt.venue}</span>
                        <span className="flex items-start gap-1.5 tabular-nums"><CalendarIcon />{formatLocalDateTime(evt.startsAt)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr_1.25fr] gap-3 border-dashed border-rule tabular-nums max-md:border-t max-md:pt-4 md:border-l md:pl-5">
                    <div>
                      <p className="text-xs text-muted">Ticket price</p>
                      <p className="mt-1 text-lg font-bold tracking-tight">{formatInrFromMinor(evt.ticketPriceMinor)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted">Seats available</p>
                      <p className="mt-1 text-sm font-semibold">{evt.seatsAvailable} / {evt.capacity} seats</p>
                      <progress
                        className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full bg-paper-3 accent-accent [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:bg-paper-3 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-accent"
                        aria-label="Seats available"
                        value={evt.seatsAvailable}
                        max={Math.max(evt.capacity, 1)}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end md:col-span-full xl:col-auto [&>*]:px-3!">
                    <Link to={`/admin/bookings?eventId=${encodeURIComponent(evt.id)}`} className={ui.secondary}>
                      View buyers
                    </Link>
                    <Link to={`/admin/events/${evt.id}/edit`} state={{ event: evt }} className={ui.secondary}>
                      Edit
                    </Link>
                    <button type="button" disabled={!upcoming} onClick={() => setAddSeatsEventId(evt.id)} className={ui.primary}>
                      <PlusIcon className="size-4" /> Add seats
                    </button>
                    <button type="button" onClick={() => setDeleteEventId(evt.id)} className={`${ui.danger} border-transparent!`}>
                      Delete
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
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
