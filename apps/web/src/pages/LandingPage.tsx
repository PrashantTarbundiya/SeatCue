import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import { CalendarIcon, MapPinIcon } from '../components/Icons.tsx';
import { EventLeafletMap } from '../features/map/EventLeafletMap.tsx';
import { LocationToolbar } from '../features/map/LocationToolbar.tsx';
import { useNow } from '../hooks/useNow.ts';
import { useUserLocation } from '../hooks/useUserLocation.ts';
import { formatLocalDateTime, isEventUpcoming } from '../lib/datetime.ts';
import { formatDistanceKm, hasCoordinates, type CityPreset } from '../lib/geo.ts';
import { formatInrFromMinor } from '../lib/money.ts';
import type { EventItem } from '../types/api.ts';

const EMPTY_EVENTS: EventItem[] = [];

function formatCategoryLabel(category: string): string {
  return category.charAt(0).toUpperCase() + category.slice(1);
}

export function LandingPage() {
  const { api, isAuthenticated, user, announce } = useAuth();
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

  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const mapRegionRef = useRef<HTMLDivElement | null>(null);

  const deadlines = useMemo(() => (events ?? []).map((e) => e.startsAt), [events]);
  const nowMs = useNow(deadlines);

  const fetchPublicCatalogue = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    setIsLoading(true);
    setLoadError(null);

    try {
      const response = await api.getPublicEvents(userLocation ?? undefined, {
        signal: controller.signal
      });
      if (controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }
      setEvents(response.events);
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
        setLoadError('Unable to load upcoming events right now. Please try again.');
      }
    } finally {
      if (seq === requestSeqRef.current && !controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [api, userLocation]);

  useEffect(() => {
    void fetchPublicCatalogue();
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchPublicCatalogue, refreshNonce]);

  const handleRequestBrowserLocation = () => {
    setSelectedEventId(null);
    requestBrowserLocation();
  };

  const handleSelectCity = (city: CityPreset) => {
    setSelectedEventId(null);
    selectCityPreset(city);
    announce(`Selected ${city.name} for nearby sorting.`);
  };

  const handleResetLocation = () => {
    setSelectedEventId(null);
    resetLocation();
    announce('Cleared location filter.');
  };

  const handleCheckOnMap = (evt: EventItem) => {
    setSelectedEventId(evt.id);
    setFocusNonce((n) => n + 1);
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
    <div className="space-y-16 lg:space-y-24">
      <section
        aria-labelledby="landing-hero-heading"
        className="grid grid-cols-1 gap-8 pt-2 lg:grid-cols-12 lg:items-center lg:gap-10"
      >
        <div className="min-w-0 space-y-5 lg:col-span-5">
          <h1
            id="landing-hero-heading"
            className="font-display text-3xl font-bold leading-[1.04] text-ink sm:text-4xl lg:text-[2.75rem]"
          >
            Live seats, locked ticket prices
          </h1>

          <p className="lead text-ink-2">
            Discover nearby venues on the map and reserve seats in Indian rupees.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            {isAuthenticated ? (
              <>
                <Link to="/events" className="sc-btn sc-btn-primary min-h-11">
                  Explore upcoming events
                </Link>
                <Link to="/bookings" className="sc-btn sc-btn-secondary min-h-11">
                  My Bookings
                </Link>
              </>
            ) : (
              <>
                <Link to="/register" className="sc-btn sc-btn-primary min-h-11">
                  Create account
                </Link>
                <Link to="/login" className="sc-btn sc-btn-secondary min-h-11">
                  Sign in
                </Link>
                <a
                  href="#nearby-catalogue"
                  className="sc-link whitespace-nowrap px-1 text-sm"
                >
                  Explore upcoming events
                </a>
              </>
            )}
          </div>
        </div>

        <div ref={mapRegionRef} className="min-w-0 space-y-3 lg:col-span-7">
          <LocationToolbar
            userLocation={userLocation}
            activeCityId={activeCityId}
            locationLabel={locationLabel}
            isLocating={isLocating}
            locationError={locationError}
            onRequestBrowserLocation={handleRequestBrowserLocation}
            onSelectCity={handleSelectCity}
            onReset={handleResetLocation}
          />

          <EventLeafletMap
            events={events ?? EMPTY_EVENTS}
            userLocation={userLocation}
            selectedEventId={selectedEventId}
            focusNonce={focusNonce}
            onSelectEvent={(evt) => setSelectedEventId(evt.id)}
            actionLabel={isAuthenticated ? 'Book on Events' : 'Sign in to book'}
            actionHrefForEvent={() => (isAuthenticated ? '/events' : '/login')}
            heightClassName="min-h-[400px] h-[420px] lg:h-[440px]"
            title="Upcoming event venue map"
          />
        </div>
      </section>

      <section
        id="nearby-catalogue"
        aria-labelledby="landing-events-heading"
        className="space-y-6 border-t border-ink pt-10 lg:pt-12"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="landing-events-heading"
              className="font-display text-2xl font-bold text-ink sm:text-3xl lg:text-[2.5rem]"
            >
              {userLocation ? 'Upcoming events sorted nearby' : 'Upcoming events'}
            </h2>
            <p className="mt-2 text-sm text-ink-2">
              {userLocation
                ? 'Pinned venues appear nearest first, with coordinates ready to inspect on the map.'
                : 'Select your location or a city above to sort upcoming venues by distance.'}
            </p>
          </div>

          {events && events.length > 0 ? (
            <p className="text-sm font-semibold text-ink-2 tabular-nums">
              Showing {events.length} {events.length === 1 ? 'event' : 'events'}
            </p>
          ) : null}
        </div>

        {isLoading && events === null ? (
          <div role="status" className="sc-card p-8 text-center text-sm text-ink-2">
            Loading upcoming events…
          </div>
        ) : null}

        {loadError ? (
          <FeedbackBanner
            variant="error"
            action={
              <button
                type="button"
                onClick={() => setRefreshNonce((n) => n + 1)}
                className="sc-btn sc-btn-danger-outline min-h-11"
              >
                Retry
              </button>
            }
          >
            <span>{loadError}</span>
          </FeedbackBanner>
        ) : null}

        {!isLoading && !loadError && events !== null && events.length === 0 ? (
          <div className="sc-card p-8 text-center">
            <h3 className="mx-auto font-display text-lg font-bold text-ink">
              No upcoming events scheduled
            </h3>
            <p className="mt-1.5 text-sm text-ink-2">
              {user?.role === 'admin'
                ? 'Add an upcoming event from Admin events to publish it on the box office map.'
                : 'Published upcoming performances will appear here with venue coordinates and seat counts.'}
            </p>
          </div>
        ) : null}

        {events !== null && events.length > 0 ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {events.map((evt) => {
              const hasStarted = !isEventUpcoming(evt.startsAt, nowMs);
              const isSoldOut = evt.seatsAvailable <= 0;
              const isPinned = hasCoordinates(evt);
              const isSelected = selectedEventId === evt.id;

              let statusLabel = 'Available';
              let statusClass = 'bg-accent-soft text-accent-soft-ink';
              if (hasStarted) {
                statusLabel = 'Started';
                statusClass = 'border border-rule bg-paper-3 text-ink-2';
              } else if (isSoldOut) {
                statusLabel = 'Sold out';
                statusClass =
                  'border border-warning-rule bg-warning-soft text-warning-soft-ink';
              }

              return (
                <article
                  key={evt.id}
                  className={
                    isSelected
                      ? 'sc-card flex min-w-0 flex-col justify-between border-ink p-5'
                      : 'sc-card flex min-w-0 flex-col justify-between p-5'
                  }
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="sc-tag border border-rule bg-paper-2 text-ink-2">
                          {formatCategoryLabel(evt.category)}
                        </span>
                        <span className="sc-tag border border-rule bg-paper font-outlier font-normal text-ink-2">
                          {evt.code}
                        </span>
                      </div>
                      <span className={`sc-tag ${statusClass}`}>{statusLabel}</span>
                    </div>

                    <h3 className="mt-3 max-w-none font-display text-lg font-bold leading-snug text-ink">
                      {evt.name}
                    </h3>

                    <dl className="mt-3 space-y-2 text-sm text-ink-2">
                      <div className="flex items-start gap-2">
                        <dt className="sr-only">Venue</dt>
                        <MapPinIcon className="mt-0.5 shrink-0 text-muted" />
                        <dd className="min-w-0 break-words">
                          {evt.venue}
                          {evt.locationLabel ? `, ${evt.locationLabel}` : ''}
                        </dd>
                      </div>
                      <div className="flex items-start gap-2">
                        <dt className="sr-only">Start time</dt>
                        <CalendarIcon className="mt-0.5 shrink-0 text-muted" />
                        <dd className="tabular-nums">{formatLocalDateTime(evt.startsAt)}</dd>
                      </div>
                    </dl>

                    {typeof evt.distanceKm === 'number' ? (
                      <p className="mt-3">
                        <span className="sc-tag bg-accent-soft text-accent-soft-ink tabular-nums">
                          {formatDistanceKm(evt.distanceKm)}
                        </span>
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-5 border-t border-rule pt-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <p className="text-xs text-muted">Ticket price</p>
                        <p className="font-display text-lg font-bold text-ink tabular-nums">
                          {formatInrFromMinor(evt.ticketPriceMinor)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-muted">Availability</p>
                        <p className="text-sm font-semibold text-ink-2 tabular-nums">
                          {evt.seatsAvailable} of {evt.capacity} seats left
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                      {isPinned ? (
                        <button
                          type="button"
                          onClick={() => handleCheckOnMap(evt)}
                          className="sc-btn sc-btn-secondary min-h-11"
                        >
                          Check on map
                        </button>
                      ) : (
                        <span className="text-xs text-muted">Location pin pending</span>
                      )}

                      <Link
                        to={isAuthenticated ? '/events' : '/login'}
                        className="sc-link whitespace-nowrap text-sm"
                      >
                        {isAuthenticated ? 'Book on Events' : 'Sign in to book'}
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : null}
      </section>

      <section
        aria-labelledby="guarantees-heading"
        className="sc-well px-5 py-10 sm:px-8 lg:py-14"
      >
        <h2
          id="guarantees-heading"
          className="font-display text-2xl font-bold text-ink sm:text-3xl lg:text-[2.5rem]"
        >
          Box office guarantees
        </h2>
        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
          <div className="min-w-0 border-t border-ink pt-4">
            <h3 className="font-display text-lg font-bold text-ink">Price snapshot lock</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              Confirmed bookings record the exact unit and total INR amount from purchase time.
            </p>
          </div>
          <div className="min-w-0 border-t border-ink pt-4">
            <h3 className="font-display text-lg font-bold text-ink">Row-locked seat count</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              Concurrent checkouts lock the event row so remaining seats never drop below zero.
            </p>
          </div>
          <div className="min-w-0 border-t border-ink pt-4">
            <h3 className="font-display text-lg font-bold text-ink">Pre-start cancellation</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              Confirmed bookings can be cancelled before start time to restore seats immediately.
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="how-heading" className="space-y-6">
        <h2
          id="how-heading"
          className="font-display text-2xl font-bold text-ink sm:text-3xl lg:text-[2.5rem]"
        >
          How booking works
        </h2>
        <ol className="divide-y divide-rule border-t border-b border-ink">
          <li className="grid grid-cols-1 gap-2 py-5 sm:grid-cols-12 sm:items-baseline sm:gap-6">
            <span className="font-outlier text-sm text-accent sm:col-span-1">01</span>
            <h3 className="font-display text-lg font-bold text-ink sm:col-span-4">
              Inspect venues on the map
            </h3>
            <p className="text-sm text-ink-2 sm:col-span-7">
              Use browser geolocation or pick a city to sort upcoming performances nearest first.
            </p>
          </li>
          <li className="grid grid-cols-1 gap-2 py-5 sm:grid-cols-12 sm:items-baseline sm:gap-6">
            <span className="font-outlier text-sm text-accent sm:col-span-1">02</span>
            <h3 className="font-display text-lg font-bold text-ink sm:col-span-4">
              Reserve your seats
            </h3>
            <p className="text-sm text-ink-2 sm:col-span-7">
              Sign in, choose your ticket quantity, and receive a unique booking reference.
            </p>
          </li>
          <li className="grid grid-cols-1 gap-2 py-5 sm:grid-cols-12 sm:items-baseline sm:gap-6">
            <span className="font-outlier text-sm text-accent sm:col-span-1">03</span>
            <h3 className="font-display text-lg font-bold text-ink sm:col-span-4">
              Manage anytime before start
            </h3>
            <p className="text-sm text-ink-2 sm:col-span-7">
              Review locked receipts in My Bookings or cancel before the event begins.
            </p>
          </li>
        </ol>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-ink pt-8 pb-4 text-sm text-ink-2">
        <div className="min-w-0">
          <p className="font-display text-base font-bold text-ink">SeatCue</p>
          <p className="mt-1 text-xs text-muted">
            Box office ticketing and live venue seat inventory.
          </p>
        </div>

        <nav aria-label="Footer" className="flex flex-wrap items-center gap-4">
          <Link to="/" className="sc-link whitespace-nowrap text-sm">
            Home
          </Link>
          {isAuthenticated ? (
            <>
              <Link to="/events" className="sc-link whitespace-nowrap text-sm">
                Events
              </Link>
              <Link to="/bookings" className="sc-link whitespace-nowrap text-sm">
                My Bookings
              </Link>
            </>
          ) : (
            <>
              <Link to="/login" className="sc-link whitespace-nowrap text-sm">
                Sign in
              </Link>
              <Link to="/register" className="sc-link whitespace-nowrap text-sm">
                Register
              </Link>
            </>
          )}
        </nav>
      </footer>
    </div>
  );
}
