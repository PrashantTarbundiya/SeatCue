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

  return (
    <div className="space-y-6">
      <div className={ui.heading}>
        <div>
          <h1 className={ui.title}>
            Manage events
          </h1>
          <p className={ui.intro}>
            Manage performances, ticket prices and seat availability.
          </p>
        </div>

        <Link to="/admin/events/new" className={ui.primary}>
          <PlusIcon className="h-4 w-4" />
          <span>New event</span>
        </Link>
      </div>

      {statusNotice ? (
        <FeedbackBanner
          variant="success"
          action={
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="Dismiss notice"
              className={`${ui.secondary} min-h-9! px-3! py-1!`}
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
              className={`${ui.danger} min-h-9! px-3! py-1!`}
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
        <div className="space-y-3">
          {events.map((evt) => {
            const upcoming = isEventUpcoming(evt.startsAt, nowMs);
            return (
              <article key={evt.id} className="mb-0! border-b border-rule px-1 py-6 wrap-anywhere first:pt-0">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`${ui.tag} border border-rule bg-paper font-outlier font-normal text-ink-2`}>
                        {evt.code}
                      </span>
                      <span className={`${ui.tag} border border-rule bg-paper-2 text-ink-2`}>
                        {evt.category.charAt(0).toUpperCase() + evt.category.slice(1)}
                      </span>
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

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between lg:gap-6">
                    <div className="flex flex-wrap items-baseline gap-5">
                      <div>
                        <p className="text-xs text-muted">Price</p>
                        <p className="text-sm font-semibold text-ink tabular-nums">
                          {formatInrFromMinor(evt.ticketPriceMinor)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted">Inventory</p>
                        <p className="text-sm font-semibold text-ink tabular-nums">
                          {evt.seatsAvailable} / {evt.capacity} seats
                        </p>
                        <meter
                          className="block h-3 w-full [&::-webkit-meter-bar]:border-0 [&::-webkit-meter-bar]:bg-paper-3 [&::-webkit-meter-optimum-value]:bg-accent"
                          aria-label="Seats available"
                          value={evt.seatsAvailable}
                          max={Math.max(evt.capacity, 1)}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/admin/events/${evt.id}/edit`}
                        state={{ event: evt }}
                        className={`${ui.secondary} min-h-9! px-3! py-1!`}
                      >
                        Edit
                      </Link>
                      <button
                        type="button"
                        disabled={!upcoming}
                        onClick={() => setAddSeatsEventId(evt.id)}
                        className={`${ui.secondary} min-h-9! px-3! py-1!`}
                      >
                        Add seats
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteEventId(evt.id)}
                        className={`${ui.danger} min-h-9! px-3! py-1!`}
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
