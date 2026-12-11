import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { AlertIcon, CheckCircleIcon, PlusIcon } from '../components/Icons.tsx';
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
    }
  }, [routeNotice]);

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
      setCachedEvents(next);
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
  }, [api, setCachedEvents]);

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
    setEvents((prev) => {
      if (!prev) return prev;
      const next = prev.map((e) => (e.id === updated.id ? updated : e));
      setCachedEvents(next);
      return next;
    });
    setStatusNotice(
      `Updated inventory for ${updated.name}: ${updated.seatsAvailable} of ${updated.capacity} seats available.`
    );
  };

  const handleEventDeleted = (eventId: string, eventName: string) => {
    setEvents((prev) => {
      if (!prev) return prev;
      const next = prev.filter((e) => e.id !== eventId);
      setCachedEvents(next);
      return next;
    });
    setStatusNotice(`Deleted event ${eventName}.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-medium tracking-tight text-stone-900 sm:text-3xl">
            Manage events
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Create upcoming performances, edit details, add seat capacity, or remove unused events.
          </p>
        </div>

        <Link
          to="/admin/events/new"
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
        >
          <PlusIcon className="h-4 w-4" />
          <span>New event</span>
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

      {isLoading && events === null ? (
        <div
          role="status"
          className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600"
        >
          Loading upcoming catalogue...
        </div>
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

      {!isLoading && !loadError && events !== null && events.length === 0 ? (
        <section className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
          <h2 className="text-base font-medium text-stone-900">No upcoming events</h2>
          <p className="mt-1.5 text-sm text-stone-600">
            Create an event to open ticket sales in SeatCue.
          </p>
          <div className="mt-4">
            <Link
              to="/admin/events/new"
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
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
              <article
                key={evt.id}
                className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded border border-stone-200 px-2 py-0.5 font-mono text-xs text-stone-700">
                        {evt.code}
                      </span>
                      <span className="rounded border border-stone-200 bg-stone-50 px-2 py-0.5 text-xs text-stone-700">
                        {evt.category.charAt(0).toUpperCase() + evt.category.slice(1)}
                      </span>
                      {!upcoming ? (
                        <span className="rounded border border-stone-300 bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700">
                          Started
                        </span>
                      ) : null}
                    </div>

                    <h2 className="text-lg font-medium text-stone-900">{evt.name}</h2>

                    <p className="text-sm text-stone-600">
                      {evt.venue} ·{' '}
                      <span className="tabular-nums">{formatLocalDateTime(evt.startsAt)}</span>
                    </p>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between lg:gap-6">
                    <div className="flex flex-wrap items-baseline gap-5">
                      <div>
                        <p className="text-xs text-stone-500">Price</p>
                        <p className="text-sm font-medium text-stone-900 tabular-nums">
                          {formatInrFromMinor(evt.ticketPriceMinor)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-stone-500">Inventory</p>
                        <p className="text-sm font-medium text-stone-900 tabular-nums">
                          {evt.seatsAvailable} / {evt.capacity} seats
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/admin/events/${evt.id}/edit`}
                        state={{ event: evt }}
                        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                      >
                        Edit
                      </Link>
                      <button
                        type="button"
                        disabled={!upcoming}
                        onClick={() => setAddSeatsEventId(evt.id)}
                        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                      >
                        Add seats
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteEventId(evt.id)}
                        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-800 transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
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
        onRefreshCatalogue={() => {
          setRefreshNonce((n) => n + 1);
        }}
      />

      <DeleteEventDialog
        event={deleteEvent}
        onClose={() => setDeleteEventId(null)}
        onDeleted={handleEventDeleted}
      />
    </div>
  );
}
