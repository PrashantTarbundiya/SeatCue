import { ui } from '../components/ui.ts';
import { PageHeading } from '../components/PageHeading.tsx';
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
import { isEventUpcoming } from '../lib/datetime.ts';
import { MapPinIcon } from '../components/Icons.tsx';
import { formatInrFromMinor } from '../lib/money.ts';
import { LocationToolbar } from '../features/map/LocationToolbar.tsx';
import { useNow } from '../hooks/useNow.ts';
import { useUserLocation } from '../hooks/useUserLocation.ts';
import {
  formatDistanceKm,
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

const COMPACT_QUERY = '(width < 64rem)';

export function EventsPage() {
  const { api, cachedEvents, setCachedEvents, announce } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const appliedFilters = useMemo(() => readFiltersFromParams(searchParams), [searchParams]);
  const filterCount = Object.values(appliedFilters).filter(Boolean).length;
  const filtersActive = filterCount > 0;

  const [events, setEvents] = useState<EventItem[] | null>(() =>
    filtersActive ? null : cachedEvents
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rangeErrors, setRangeErrors] = useState<FilterRangeErrors | undefined>(undefined);
  const [nextCursor, setNextCursor] = useState<string>();
  const [paged, setPaged] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [listView, setListView] = useState(false);
  const [sortNearby, setSortNearby] = useState(true);
  const [overviewNonce, setOverviewNonce] = useState(0);
  const [showVenueMap, setShowVenueMap] = useState(false);
  const [desktopFilters, setDesktopFilters] = useState(true);
  const [compactFilters, setCompactFilters] = useState(false);
  const [compact, setCompact] = useState(() => window.matchMedia?.(COMPACT_QUERY).matches ?? false);
  const showFilters = compact ? compactFilters : desktopFilters;
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const media = window.matchMedia?.(COMPACT_QUERY);
    const update = (event: MediaQueryListEvent) => {
      setCompact(event.matches);
      setCompactFilters(false);
    };
    media?.addEventListener?.('change', update);
    return () => media?.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    if (compact && compactFilters) {
      const results = resultsRef.current;
      if (results && results.getBoundingClientRect().top > 0) {
        results.scrollIntoView?.({ block: 'start' });
      }
    }
  }, [compact, compactFilters]);

  const dismissCompactFilters = () => {
    setCompactFilters(false);
    filterButtonRef.current?.focus({ preventScroll: true });
  };

  const revealResults = () => {
    if (compact && compactFilters) dismissCompactFilters();
    const results = resultsRef.current;
    if (results && results.getBoundingClientRect().top < 0) {
      results.scrollIntoView?.({ block: 'start' });
    }
  };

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
  const venueListRef = useRef<HTMLOListElement | null>(null);
  const mapRegionRef = useRef<HTMLDivElement | null>(null);

  const deadlines = useMemo(
    () => (events ?? []).map((evt) => evt.startsAt),
    [events]
  );
  const nowMs = useNow(deadlines);

  // Small complete catalogues can filter and sort locally. For partial results
  // the server must apply these controls before taking the next page.
  const nearby = paged && sortNearby ? userLocation ?? undefined : undefined;
  const onlyAvailable = paged && availableOnly;
  const fetchCatalogue = useCallback(async (cursor?: string) => {
    if (!cursor) setNextCursor(undefined);
    const validatedRange = validateFilterRange({
      fromDate: appliedFilters.fromDate,
      toDate: appliedFilters.toDate,
      minPrice: appliedFilters.minPrice,
      maxPrice: appliedFilters.maxPrice
    });

    if (Object.keys(validatedRange.errors).length > 0) {
      setRangeErrors(validatedRange.errors);
      setDesktopFilters(true);
      setCompactFilters(true);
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
      const result = await api.catalogue(filtersActive ? {
        name: appliedFilters.name || undefined,
        venue: appliedFilters.venue || undefined,
        category: appliedFilters.category || undefined,
        startsFrom: validatedRange.startsFrom,
        startsBefore: validatedRange.startsBefore,
        minPriceMinor: validatedRange.minPriceMinor,
        maxPriceMinor: validatedRange.maxPriceMinor
      } : undefined, { signal: controller.signal, cursor, nearby, availableOnly: onlyAvailable });

      if (controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }

      setNextCursor(result.nextCursor);
      if (result.nextCursor) setPaged(true);
      setEvents(previous => cursor ? [...(previous ?? []), ...result.events] : result.events);
      if (!cursor && !filtersActive && !onlyAvailable && !nearby && !result.nextCursor) {
        setCachedEvents(result.events);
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
  }, [api, appliedFilters, filtersActive, nearby, onlyAvailable, setCachedEvents]);

  useEffect(() => {
    void fetchCatalogue();
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchCatalogue, refreshNonce]);

  const handleApplyFilters = (next: FilterValues) => {
    revealResults();
    const nextParams = buildSearchParamsFromFilters(next);
    setSelectedMapEventId(null);
    setSearchParams(nextParams);
    setRefreshNonce((n) => n + 1);
    announce('Applying event filters.');
  };

  const handleClearFilters = () => {
    revealResults();
    setAvailableOnly(false);
    setSelectedMapEventId(null);
    setSearchParams(new URLSearchParams());
    setRefreshNonce((n) => n + 1);
    announce('Cleared event filters.');
  };

  const handleBooked = (response: BookEventResponse) => {
    setCachedEvents(null);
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

  const sortedEvents = useMemo(() => {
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

  const displayedEvents = useMemo(() => {
    if (!sortedEvents || !availableOnly) return sortedEvents;
    return sortedEvents.filter((event) =>
      event.seatsAvailable > 0 && isEventUpcoming(event.startsAt, nowMs)
    );
  }, [sortedEvents, availableOnly, nowMs]);

  const mappedEvents = (displayedEvents ?? EMPTY_EVENTS).filter(hasCoordinates);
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
  };

  // Keep the active numbered venue visible without scrolling the page away from the map.
  useEffect(() => {
    const list = venueListRef.current;
    if (!list) return;
    const active = list.querySelector('button[aria-pressed="true"]');
    if (!active) {
      list.scrollTop = 0;
      return;
    }
    const row = active.getBoundingClientRect();
    const bounds = list.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [showVenueMap, selectedMapEventId, displayedEvents]);

  // The map may only be mounted after a catalogue action opens it.
  useEffect(() => {
    if (!showVenueMap || !selectedMapEventId || !mapFocusNonce) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (mapRegionRef.current && typeof mapRegionRef.current.scrollIntoView === 'function') {
      mapRegionRef.current.scrollIntoView({
        behavior: prefersReduced ? 'auto' : 'smooth',
        block: 'center'
      });
    }
  }, [mapFocusNonce, showVenueMap, selectedMapEventId]);

  return (
    <div className="space-y-4">
      <PageHeading title="Upcoming events">
        <button
          type="button"
          aria-expanded={showVenueMap}
          aria-controls={showVenueMap ? 'events-venue-panel' : undefined}
          onClick={() => setShowVenueMap((visible) => !visible)}
          className={showVenueMap ? ui.secondary : ui.primary}
        >
          <MapPinIcon className="size-4" />
          {showVenueMap ? 'Hide venue map' : 'Show venue map'}
        </button>
      </PageHeading>

      <section aria-label="Location and map controls" className="space-y-4">
        <LocationToolbar
          variant="catalogue"
          nearbyFirst={sortNearby}
          userLocation={userLocation}
          activeCityId={activeCityId}
          locationLabel={locationLabel}
          isLocating={isLocating}
          locationError={locationError}
          onRequestBrowserLocation={handleRequestBrowserLocation}
          onSelectCity={handleSelectCity}
          onReset={handleResetLocation}
          extraControls={
            userLocation ? (
              <button
                type="button"
                aria-pressed={sortNearby}
                onClick={() => setSortNearby((v) => !v)}
                className={`${ui.button} border-paper/40 text-paper hover:border-paper aria-pressed:bg-accent-soft aria-pressed:text-accent-soft-ink sm:ml-auto`}
              >
                Sort nearby first
              </button>
            ) : null
          }
        />

        {showVenueMap ? (
          <div id="events-venue-panel" className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(20rem,0.85fr)_minmax(0,1.65fr)]">
            <section aria-label="Mapped events" className="flex min-w-0 flex-col overflow-hidden rounded-card border border-rule bg-paper">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-ink px-4 py-3 text-paper">
                <h2 className="text-lg font-bold tracking-tight">Venue map</h2>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMapEventId(null);
                    setOverviewNonce((n) => n + 1);
                  }}
                  className="min-h-9 cursor-pointer text-sm font-semibold text-accent-soft underline-offset-4 hover:underline"
                >
                  Show all pins
                </button>
              </div>
              {mappedEvents.length ? (
                <ol ref={venueListRef} className="max-h-48 divide-y divide-rule overflow-y-auto overscroll-contain lg:max-h-[24rem]">
                  {mappedEvents.map((evt, index) => (
                    <li key={evt.id}>
                      <button
                        type="button"
                        aria-pressed={selectedMapEventId === evt.id}
                        onClick={() => handleCheckOnMap(evt)}
                        className="group flex w-full cursor-pointer items-start gap-3 p-4 text-left hover:bg-paper-2 focus-visible:-outline-offset-2 aria-pressed:bg-accent-soft"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-sm font-bold text-paper group-aria-pressed:bg-accent">
                          {index + 1}
                        </span>
                        <span className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
                          <strong className="leading-tight">{evt.name}</strong>
                          <span className="text-sm text-ink-2">{evt.venue}</span>
                          <span className="text-xs text-muted">
                            {typeof evt.distanceKm === 'number' ? formatDistanceKm(evt.distanceKm) : evt.locationLabel}
                          </span>
                        </span>
                        <span className="grid max-w-[42%] justify-items-end gap-1 text-right text-sm font-semibold tabular-nums wrap-anywhere">
                          {formatInrFromMinor(evt.ticketPriceMinor)}
                          <span className="text-xs text-muted">{evt.seatsAvailable ? `${evt.seatsAvailable} left` : 'Sold out'}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="p-5 text-sm text-ink-2">No venues pinned for these results.</p>
              )}
            </section>
            <div ref={mapRegionRef} className="min-w-0 scroll-my-4">
              <EventLeafletMap
                numberedPins
                overviewNonce={overviewNonce}
                events={displayedEvents ?? EMPTY_EVENTS}
                userLocation={userLocation}
                selectedEventId={selectedMapEventId}
                focusNonce={mapFocusNonce}
                onSelectEvent={(evt) => setSelectedMapEventId(evt.id)}
                actionLabel="Book tickets"
                onActionEvent={(chosen) => setSelectedEvent(chosen)}
                heightClassName="h-[clamp(19rem,55dvh,26.25rem)] lg:h-[440px]"
                title="Upcoming events venue map"
              />
            </div>
          </div>
        ) : null}
      </section>

      <div
        ref={resultsRef}
        className={`grid grid-cols-1 items-start gap-x-5 gap-y-4 xl:gap-x-7 ${showFilters ? 'lg:grid-cols-[19rem_minmax(0,1fr)]' : ''}`}
      >
        <div
          className="sticky top-0 z-20 min-w-0 bg-paper lg:contents"
          onKeyDown={(event) => {
            if (compact && compactFilters && event.key === 'Escape') dismissCompactFilters();
          }}
        >
          <div className="col-span-full flex min-h-16 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-rule bg-paper py-2 lg:sticky lg:top-0 lg:z-20">
            <div className="flex min-w-0 items-center gap-4">
              <button
                ref={filterButtonRef}
                type="button"
                className={`${showFilters ? ui.primary : ui.secondary} gap-1.5! px-3! max-sm:px-2! max-sm:text-xs!`}
                aria-label={showFilters ? 'Hide filters' : 'Show filters'}
                aria-controls="catalogue-filters"
                aria-expanded={showFilters}
                onClick={() => compact ? setCompactFilters(!showFilters) : setDesktopFilters(!showFilters)}
              >
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M1 5h5m4 0h7M1 13h8m4 0h4" />
                  <circle cx="8" cy="5" r="2" /><circle cx="11" cy="13" r="2" />
                </svg>
                <span className="hidden sm:inline">{showFilters ? 'Hide filters' : 'Show filters'}</span>
                <span className="sm:hidden">{showFilters ? 'Hide' : 'Filters'}</span>
                {filterCount > 0 && <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-xs text-accent-soft-ink">{filterCount}</span>}
              </button>
              <p className="text-sm font-semibold tabular-nums max-sm:sr-only" aria-live="polite">
                {displayedEvents && !loadError ? (
                  <>Showing {displayedEvents.length} {displayedEvents.length === 1 ? 'event' : 'events'}</>
                ) : null}
              </p>
            </div>
            <div className="flex items-center gap-2 sm:gap-5 max-[23rem]:gap-1">
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold max-sm:text-xs">
                <input
                  type="checkbox"
                  className="size-4 cursor-pointer rounded accent-accent focus-visible:outline-2 focus-visible:outline-offset-2"
                  checked={availableOnly}
                  onChange={(e) => {
                    revealResults();
                    setAvailableOnly(e.target.checked);
                    setSelectedMapEventId(null);
                  }}
                />
                <span>Available<span className="max-[23rem]:sr-only"> only</span></span>
              </label>
              <div role="group" aria-label="Event layout" className="flex rounded-control border border-rule bg-paper-2 p-0.5">
                {[{ label: 'Grid view', list: false }, { label: 'List view', list: true }].map(({ label, list }) => (
                  <button
                    key={label}
                    type="button"
                    aria-label={label}
                    title={label}
                    aria-pressed={listView === list}
                    onClick={() => setListView(list)}
                    className="grid size-9 cursor-pointer place-items-center rounded-[0.5rem] text-muted transition-colors hover:bg-accent-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:bg-ink aria-pressed:text-paper"
                  >
                    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                      {!list ? (
                        <path d="M2 2h5v5H2zM11 2h5v5h-5zM2 11h5v5H2zM11 11h5v5h-5z" />
                      ) : (
                        <path d="M1 3h3m2 0h11M1 9h3m2 0h11M1 15h3m2 0h11" />
                      )}
                    </svg>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div
            id="catalogue-filters"
            hidden={!showFilters}
            className="min-w-0 self-start max-lg:py-2 max-lg:shadow-filters lg:sticky lg:top-20"
          >
            <EventFilters
              appliedFilters={appliedFilters}
              externalErrors={rangeErrors}
              onApply={handleApplyFilters}
              onClear={handleClearFilters}
            />
          </div>
        </div>

        <div
          className="min-w-0 space-y-4 [&_button]:scroll-mt-20"
          onFocusCapture={() => {
            if (compact && compactFilters) setCompactFilters(false);
          }}
        >
          {displayedEvents && !loadError && (
            <p className="text-xs font-semibold text-muted sm:hidden" aria-hidden="true">
              {displayedEvents.length} {displayedEvents.length === 1 ? 'event' : 'events'}
            </p>
          )}
          {isLoading && events === null ? (
            <div role="status" className={`${ui.card} p-8 text-center text-sm text-ink-2`}>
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
                  className={`${ui.danger} min-h-9! px-3! py-1!`}
                >
                  Retry
                </button>
              }
            >
              <span>{loadError}</span>
            </FeedbackBanner>
          ) : null}

          {!isLoading && !loadError && availableOnly && displayedEvents?.length === 0 ? (
            <section className={ui.empty}>
              <h2 className="font-bold">No tickets available</h2>
              <button type="button" className={`${ui.secondary} mt-4`} onClick={() => setAvailableOnly(false)}>
                Show all events
              </button>
            </section>
          ) : !isLoading && !loadError && displayedEvents !== null && displayedEvents.length === 0 ? (
            <section className={ui.empty}>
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
                    className={ui.secondary}
                  >
                    Clear filters
                  </button>
                </div>
              ) : null}
            </section>
          ) : null}

          {displayedEvents !== null && displayedEvents.length > 0 ? (
            <div className={listView ? 'divide-y divide-rule border-y border-ink' : 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,18.5rem),1fr))] gap-5'}>
              {displayedEvents.map((evt) => (
                <EventCard
                  key={evt.id}
                  listView={listView}
                  event={evt}
                  nowMs={nowMs}
                  onBook={(chosen) => setSelectedEvent(chosen)}
                  onCheckOnMap={handleCheckOnMap}
                />
              ))}
            </div>
          ) : null}
          {nextCursor && (
            <button type="button" className={`${ui.secondary} w-full`} disabled={isLoading}
              onClick={() => void fetchCatalogue(nextCursor)}>
              {isLoading ? 'Loading…' : 'Load more events'}
            </button>
          )}
        </div>
      </div>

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
