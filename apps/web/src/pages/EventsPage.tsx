import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { AlertIcon } from '../components/Icons.tsx';
import { BookingDialog } from '../features/events/BookingDialog.tsx';
import { EventCard } from '../features/events/EventCard.tsx';
import { EventFilters } from '../features/events/EventFilters.tsx';
import type { FilterValues } from '../features/events/filterTypes.ts';
import { useNow } from '../hooks/useNow.ts';
import { validateFilterRange, type FilterRangeErrors } from '../lib/validation.ts';
import type { BookEventResponse, EventItem } from '../types/api.ts';

function readFiltersFromParams(searchParams: URLSearchParams): FilterValues {
  return {
    name: searchParams.get('name') ?? '',
    venue: searchParams.get('venue') ?? '',
    category: searchParams.get('category') ?? '',
    fromDate: searchParams.get('fromDate') ?? '',
    toDate: searchParams.get('toDate') ?? '',
    minPrice: searchParams.get('minPrice') ?? '',
    maxPrice: searchParams.get('maxPrice') ?? ''
  };
}

function buildSearchParamsFromFilters(filters: FilterValues): URLSearchParams {
  const next = new URLSearchParams();
  if (filters.name) next.set('name', filters.name);
  if (filters.venue) next.set('venue', filters.venue);
  if (filters.category) next.set('category', filters.category);
  if (filters.fromDate) next.set('fromDate', filters.fromDate);
  if (filters.toDate) next.set('toDate', filters.toDate);
  if (filters.minPrice) next.set('minPrice', filters.minPrice);
  if (filters.maxPrice) next.set('maxPrice', filters.maxPrice);
  return next;
}

function hasAnyFilter(filters: FilterValues): boolean {
  return Boolean(
    filters.name ||
      filters.venue ||
      filters.category ||
      filters.fromDate ||
      filters.toDate ||
      filters.minPrice ||
      filters.maxPrice
  );
}

export function EventsPage() {
  const { api, cachedEvents, setCachedEvents, announce } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [events, setEvents] = useState<EventItem[] | null>(cachedEvents);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rangeErrors, setRangeErrors] = useState<FilterRangeErrors | undefined>(undefined);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const appliedFilters = useMemo(() => readFiltersFromParams(searchParams), [searchParams]);
  const filtersActive = useMemo(() => hasAnyFilter(appliedFilters), [appliedFilters]);

  const deadlines = useMemo(
    () => (events ?? []).map((evt) => evt.startsAt),
    [events]
  );
  const nowMs = useNow(deadlines);

  const fetchCatalogue = useCallback(async () => {
    const validatedRange = validateFilterRange({
      fromDate: appliedFilters.fromDate,
      toDate: appliedFilters.toDate,
      minPrice: appliedFilters.minPrice,
      maxPrice: appliedFilters.maxPrice
    });

    if (Object.keys(validatedRange.errors).length > 0) {
      setRangeErrors(validatedRange.errors);
      setIsLoading(false);
      return;
    }

    setRangeErrors(undefined);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    setIsLoading(true);
    setLoadError(null);

    try {
      const nextEvents = filtersActive
        ? await api.searchEvents(
            {
              name: appliedFilters.name || undefined,
              venue: appliedFilters.venue || undefined,
              category: appliedFilters.category || undefined,
              startsFrom: validatedRange.startsFrom,
              startsBefore: validatedRange.startsBefore,
              minPriceMinor: validatedRange.minPriceMinor,
              maxPriceMinor: validatedRange.maxPriceMinor
            },
            { signal: controller.signal }
          )
        : await api.listEvents({ signal: controller.signal });

      if (controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }

      setEvents(nextEvents);
      setCachedEvents(nextEvents);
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
        setLoadError('Unable to load upcoming events. Please try again.');
      }
    } finally {
      if (seq === requestSeqRef.current && !controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [api, appliedFilters, filtersActive, setCachedEvents]);

  useEffect(() => {
    void fetchCatalogue();
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchCatalogue, refreshNonce]);

  const handleApplyFilters = (next: FilterValues) => {
    const nextParams = buildSearchParamsFromFilters(next);
    setSearchParams(nextParams);
    setRefreshNonce((n) => n + 1);
    announce('Applying event filters.');
  };

  const handleClearFilters = () => {
    setSearchParams(new URLSearchParams());
    setRefreshNonce((n) => n + 1);
    announce('Cleared event filters.');
  };

  const handleBooked = (response: BookEventResponse) => {
    setEvents((prev) => {
      if (!prev) return prev;
      const updated = prev.map((item) =>
        item.id === response.booking.eventId
          ? { ...item, seatsAvailable: response.seatsAvailable }
          : item
      );
      setCachedEvents(updated);
      return updated;
    });
  };

  const selectedEvent = useMemo(
    () => (selectedEventId && events ? events.find((e) => e.id === selectedEventId) ?? null : null),
    [events, selectedEventId]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-medium tracking-tight text-stone-900 sm:text-3xl">
            Upcoming events
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Browse scheduled performances, check live seat availability, and book tickets.
          </p>
        </div>
        {events && events.length > 0 ? (
          <p className="text-sm text-stone-600 tabular-nums">
            Showing {events.length} {events.length === 1 ? 'event' : 'events'}
          </p>
        ) : null}
      </div>

      <EventFilters
        appliedFilters={appliedFilters}
        externalErrors={rangeErrors}
        onApply={handleApplyFilters}
        onClear={handleClearFilters}
      />

      {isLoading && events === null ? (
        <div
          role="status"
          className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600"
        >
          Loading upcoming events...
        </div>
      ) : null}

      {isLoading && events !== null ? (
        <p role="status" className="text-xs font-medium text-stone-600">
          Refreshing upcoming events...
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

      {!isLoading && !loadError && events !== null && events.length === 0 ? (
        <section className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
          <h2 className="text-base font-medium text-stone-900">
            {filtersActive
              ? 'No upcoming events match your filters'
              : 'No upcoming events scheduled'}
          </h2>
          <p className="mt-1.5 text-sm text-stone-600">
            {filtersActive
              ? 'Try widening your date or price bounds, or clear all filters to see every upcoming event.'
              : 'New events added by an administrator will appear here.'}
          </p>
          {filtersActive ? (
            <div className="mt-4">
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex min-h-10 items-center justify-center rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
              >
                Clear filters
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {events !== null && events.length > 0 ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {events.map((evt) => (
            <EventCard
              key={evt.id}
              event={evt}
              nowMs={nowMs}
              onBook={(chosen) => setSelectedEventId(chosen.id)}
            />
          ))}
        </div>
      ) : null}

      <BookingDialog
        event={selectedEvent}
        nowMs={nowMs}
        onClose={() => setSelectedEventId(null)}
        onBooked={handleBooked}
        onRefreshCatalogue={() => {
          setRefreshNonce((n) => n + 1);
        }}
      />
    </div>
  );
}
