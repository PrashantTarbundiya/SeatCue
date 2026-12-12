import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import { BookingDialog } from '../features/events/BookingDialog.tsx';
import { EventCard } from '../features/events/EventCard.tsx';
import { EventFilters } from '../features/events/EventFilters.tsx';
import type { FilterValues } from '../features/events/filterTypes.ts';
import { EventLeafletMap } from '../features/map/EventLeafletMap.tsx';
import { LocationToolbar } from '../features/map/LocationToolbar.tsx';
import { useNow } from '../hooks/useNow.ts';
import { useUserLocation } from '../hooks/useUserLocation.ts';
import {
  hasCoordinates,
  haversineDistanceKm,
  sortEventsNearbyFirst,
  type CityPreset
} from '../lib/geo.ts';
import { validateFilterRange, type FilterRangeErrors } from '../lib/validation.ts';
import type { BookEventResponse, EventItem } from '../types/api.ts';

const EMPTY_EVENTS: EventItem[] = [];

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

  const appliedFilters = useMemo(() => readFiltersFromParams(searchParams), [searchParams]);
  const filtersActive = useMemo(() => hasAnyFilter(appliedFilters), [appliedFilters]);

  const [events, setEvents] = useState<EventItem[] | null>(() =>
    filtersActive ? null : cachedEvents
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rangeErrors, setRangeErrors] = useState<FilterRangeErrors | undefined>(undefined);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null);
  const [sortNearby, setSortNearby] = useState(true);
  const [showVenueMap, setShowVenueMap] = useState(false);
  const [selectedMapEventId, setSelectedMapEventId] = useState<string | null>(null);
  const [mapFocusNonce, setMapFocusNonce] = useState(0);

  const {
    userLocation,
    activeCityId,
    locationLabel,
    isLocating,
    locationError,
    requestBrowserLocation,
    selectCityPreset,
    resetLocation
  } = useUserLocation();

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const mapRegionRef = useRef<HTMLDivElement | null>(null);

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
  }, [api, appliedFilters, filtersActive]);

  useEffect(() => {
    if (events !== null && !filtersActive) {
      setCachedEvents(events);
    }
  }, [events, filtersActive, setCachedEvents]);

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
    setEvents((prev) =>
      prev
        ? prev.map((item) =>
            item.id === response.booking.eventId
              ? { ...item, seatsAvailable: response.seatsAvailable }
              : item
          )
        : prev
    );
  };

  const activeSelectedEvent = useMemo(
    () =>
      selectedEvent
        ? (events?.find((e) => e.id === selectedEvent.id) ?? selectedEvent)
        : null,
    [events, selectedEvent]
  );

  const displayedEvents = useMemo(() => {
    if (!events) {
      return null;
    }
    if (!userLocation) {
      return events;
    }
    if (sortNearby) {
      return sortEventsNearbyFirst(events, userLocation);
    }
    return events.map((item) =>
      hasCoordinates(item)
        ? {
            ...item,
            distanceKm: haversineDistanceKm(userLocation, {
              lat: item.latitude,
              lng: item.longitude
            })
          }
        : item
    );
  }, [events, sortNearby, userLocation]);

  const handleRequestBrowserLocation = () => {
    setSortNearby(true);
    setSelectedMapEventId(null);
    requestBrowserLocation();
  };

  const handleSelectCity = (city: CityPreset) => {
    setSortNearby(true);
    setSelectedMapEventId(null);
    selectCityPreset(city);
    announce(`Selected ${city.name} for nearby sorting.`);
  };

  const handleResetLocation = () => {
    resetLocation();
    setSortNearby(true);
    setSelectedMapEventId(null);
    announce('Cleared location filter.');
  };

  const handleCheckOnMap = (evt: EventItem) => {
    setShowVenueMap(true);
    setSelectedMapEventId(evt.id);
    setMapFocusNonce((n) => n + 1);
    announce(`Centered venue map on ${evt.name} at ${evt.venue}.`);
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (mapRegionRef.current && typeof mapRegionRef.current.scrollIntoView === 'function') {
      mapRegionRef.current.scrollIntoView({
        behavior: prefersReduced ? 'auto' : 'smooth',
        block: 'nearest'
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">
            Upcoming events
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            Browse scheduled performances, check live seat availability, and book tickets.
          </p>
        </div>
        {displayedEvents && displayedEvents.length > 0 ? (
          <p className="text-sm font-semibold text-ink-2 tabular-nums">
            Showing {displayedEvents.length} {displayedEvents.length === 1 ? 'event' : 'events'}
          </p>
        ) : null}
      </div>

      <section
        aria-label="Location and map controls"
        className="space-y-4 rounded-card border border-rule bg-paper-2 p-4 sm:p-5"
      >
        <LocationToolbar
          userLocation={userLocation}
          activeCityId={activeCityId}
          locationLabel={locationLabel}
          isLocating={isLocating}
          locationError={locationError}
          onRequestBrowserLocation={handleRequestBrowserLocation}
          onSelectCity={handleSelectCity}
          onReset={handleResetLocation}
          extraControls={
            <>
              {userLocation ? (
                <button
                  type="button"
                  aria-pressed={sortNearby}
                  onClick={() => setSortNearby((v) => !v)}
                  className={
                    sortNearby
                      ? 'sc-btn min-h-11 border-ink bg-accent-soft text-accent-soft-ink'
                      : 'sc-btn sc-btn-secondary min-h-11'
                  }
                >
                  Sort nearby first
                </button>
              ) : null}
              <button
                type="button"
                aria-expanded={showVenueMap}
                onClick={() => setShowVenueMap((v) => !v)}
                className={
                  showVenueMap
                    ? 'sc-btn min-h-11 border-ink bg-ink text-paper'
                    : 'sc-btn sc-btn-secondary min-h-11'
                }
              >
                {showVenueMap ? 'Hide venue map' : 'Show venue map'}
              </button>
            </>
          }
        />

        {showVenueMap ? (
          <div ref={mapRegionRef}>
            <EventLeafletMap
              events={displayedEvents ?? EMPTY_EVENTS}
              userLocation={userLocation}
              selectedEventId={selectedMapEventId}
              focusNonce={mapFocusNonce}
              onSelectEvent={(evt) => setSelectedMapEventId(evt.id)}
              actionLabel="Book tickets"
              onActionEvent={(chosen) => setSelectedEvent(chosen)}
              heightClassName="min-h-[400px] h-[420px] lg:h-[440px]"
              title="Upcoming events venue map"
            />
          </div>
        ) : null}
      </section>

      <EventFilters
        appliedFilters={appliedFilters}
        externalErrors={rangeErrors}
        onApply={handleApplyFilters}
        onClear={handleClearFilters}
      />

      {isLoading && events === null ? (
        <div role="status" className="sc-card p-8 text-center text-sm text-ink-2">
          Loading upcoming events…
        </div>
      ) : null}

      {isLoading && events !== null ? (
        <p role="status" className="text-xs font-semibold text-muted">
          Refreshing upcoming events…
        </p>
      ) : null}

      {loadError ? (
        <FeedbackBanner
          variant="error"
          action={
            <button
              type="button"
              onClick={() => setRefreshNonce((n) => n + 1)}
              className="sc-btn sc-btn-danger-outline sc-btn-sm"
            >
              Retry
            </button>
          }
        >
          <span>{loadError}</span>
        </FeedbackBanner>
      ) : null}

      {!isLoading && !loadError && displayedEvents !== null && displayedEvents.length === 0 ? (
        <section className="sc-card p-8 text-center">
          <h2 className="mx-auto font-display text-base font-bold text-ink">
            {filtersActive
              ? 'No upcoming events match your filters'
              : 'No upcoming events scheduled'}
          </h2>
          <p className="mt-1.5 text-sm text-ink-2">
            {filtersActive
              ? 'Try widening your date or price bounds, or clear all filters to see every upcoming event.'
              : 'New events added by an administrator will appear here.'}
          </p>
          {filtersActive ? (
            <div className="mt-4">
              <button
                type="button"
                onClick={handleClearFilters}
                className="sc-btn sc-btn-secondary"
              >
                Clear filters
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {displayedEvents !== null && displayedEvents.length > 0 ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {displayedEvents.map((evt) => (
            <EventCard
              key={evt.id}
              event={evt}
              nowMs={nowMs}
              onBook={(chosen) => setSelectedEvent(chosen)}
              onCheckOnMap={handleCheckOnMap}
            />
          ))}
        </div>
      ) : null}

      <BookingDialog
        event={activeSelectedEvent}
        nowMs={nowMs}
        onClose={() => setSelectedEvent(null)}
        onBooked={handleBooked}
        onRefreshCatalogue={() => {
          setRefreshNonce((n) => n + 1);
        }}
      />
    </div>
  );
}
