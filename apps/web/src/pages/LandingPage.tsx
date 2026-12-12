import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import jazzPoster from '../assets/seatcue-jazz.jpg';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import { CalendarIcon, MapPinIcon, TicketIcon } from '../components/Icons.tsx';
import { EventLeafletMap } from '../features/map/EventLeafletMap.tsx';
import { LocationToolbar } from '../features/map/LocationToolbar.tsx';
import { useNow } from '../hooks/useNow.ts';
import { useUserLocation } from '../hooks/useUserLocation.ts';
import { formatLocalDateTime, isEventUpcoming } from '../lib/datetime.ts';
import { formatDistanceKm, hasCoordinates, type CityPreset } from '../lib/geo.ts';
import { formatInrFromMinor } from '../lib/money.ts';
import type { EventItem } from '../types/api.ts';
import './landing.css';

const EMPTY_EVENTS: EventItem[] = [];

function formatCategoryLabel(category: string): string {
  return category.charAt(0).toUpperCase() + category.slice(1);
}

const day = new Intl.DateTimeFormat('en-IN', { day: '2-digit' });
const month = new Intl.DateTimeFormat('en-IN', { month: 'short' });
const time = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

function ShowDate({ startsAt }: { startsAt: string }) {
  const date = new Date(startsAt);
  return (
    <time className="sc-show-date" dateTime={startsAt} title={formatLocalDateTime(startsAt)}>
      <strong>{day.format(date)}</strong>
      {month.format(date)}
    </time>
  );
}

function FeaturedTicket({ event }: { event?: EventItem }) {
  const poster = <img src={jazzPoster} alt="" width="1796" height="876" fetchPriority="high" />;
  if (!event) {
    return <div className="sc-poster">{poster}</div>;
  }

  const city = event.locationLabel?.split(',').at(-1)?.trim();
  const price = formatInrFromMinor(event.ticketPriceMinor);
  return (
    <a
      href={`#show-${event.id}`}
      aria-label={`View ${event.name}, ${event.venue}, ${formatLocalDateTime(event.startsAt)}, ${price}`}
      className="sc-poster"
    >
      {poster}
      <div className="sc-ticket-stub">
        <ShowDate startsAt={event.startsAt} />
        <div className="sc-ticket-info">
          <strong>{event.name} · {city || event.venue}</strong>
          <span>{city && `${event.venue} · `}{time.format(new Date(event.startsAt))}</span>
        </div>
        <span className="sc-ticket-price">{price}</span>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 12h14m-7-7 7 7-7 7" stroke="currentColor" strokeWidth="2" />
        </svg>
      </div>
    </a>
  );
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

  const featured = loadError ? undefined : events?.find((evt) =>
    evt.category === 'concert' && evt.seatsAvailable > 0 && isEventUpcoming(evt.startsAt, nowMs)
  );

  return (
    <div className="sc-home">
      <section aria-labelledby="landing-hero-heading" className="sc-home-hero">
        <div>
          <h1 id="landing-hero-heading">
            Live seats, <span>locked ticket</span> prices
          </h1>
          <p className="lead text-ink-2">
            Find nearby events and see how many seats are still available.
          </p>
          <div className="sc-home-actions">
            {isAuthenticated ? (
              <>
                <Link to="/events" className="sc-btn sc-btn-primary min-h-11">
                  <TicketIcon /> Explore upcoming events
                </Link>
                <Link to="/bookings" className="sc-btn sc-btn-secondary min-h-11">
                  My Bookings
                </Link>
              </>
            ) : (
              <>
                <a href="#nearby-catalogue" className="sc-btn sc-btn-primary min-h-11">
                  <TicketIcon /> Explore upcoming events
                </a>
                <Link to="/register" className="sc-btn sc-btn-secondary min-h-11">
                  Create account
                </Link>
                <Link to="/login" className="sc-link text-sm">
                  Sign in
                </Link>
              </>
            )}
          </div>
        </div>

        <FeaturedTicket event={featured} />
      </section>

      <section id="nearby-catalogue" aria-labelledby="landing-events-heading">
        <div className="sc-program-heading">
          <h2 id="landing-events-heading">
            {userLocation ? 'Upcoming events sorted nearby' : 'Upcoming events'}
          </h2>
          {events && events.length > 0 ? (
            <p className="text-sm font-semibold text-ink-2 tabular-nums">
              Showing {events.length} {events.length === 1 ? 'event' : 'events'}
            </p>
          ) : null}
        </div>

        <div className="sc-home-cities">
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
        </div>

        <div className="sc-program">
          <div className="sc-program-list">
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

            {events?.map((evt) => {
              const hasStarted = !isEventUpcoming(evt.startsAt, nowMs);
              const isSoldOut = evt.seatsAvailable <= 0;
              const status = hasStarted ? 'Started' : isSoldOut ? 'Sold out' : 'Available';
              const destination = `/events?name=${encodeURIComponent(evt.name)}`;

              return (
                <article
                  key={evt.id}
                  id={`show-${evt.id}`}
                  tabIndex={-1}
                  className="sc-program-row"
                  data-selected={selectedEventId === evt.id}
                >
                  <ShowDate startsAt={evt.startsAt} />
                  <div className="sc-show-info">
                    <p className="sc-show-type">
                      {formatCategoryLabel(evt.category)}
                      <span className="font-outlier text-muted">{evt.code}</span>
                    </p>
                    <h3>{evt.name}</h3>
                    <p>
                      <MapPinIcon />
                      <span>{evt.venue}{evt.locationLabel ? `, ${evt.locationLabel}` : ''}</span>
                    </p>
                    <p>
                      <CalendarIcon />
                      <time dateTime={evt.startsAt}>{formatLocalDateTime(evt.startsAt)}</time>
                    </p>
                    {typeof evt.distanceKm === 'number' ? (
                      <p className="font-semibold text-accent">{formatDistanceKm(evt.distanceKm)}</p>
                    ) : null}
                  </div>
                  <div className="sc-show-inventory">
                    <strong><span className="sr-only">Ticket price </span>{formatInrFromMinor(evt.ticketPriceMinor)}</strong>
                    <span className={status === 'Available' ? 'text-accent' : 'text-warning-soft-ink'}>
                      {status}
                    </span>
                    <span>{evt.seatsAvailable} of {evt.capacity} seats left</span>
                  </div>
                  <div className="sc-show-actions">
                    {hasCoordinates(evt) ? (
                      <button
                        type="button"
                        onClick={() => handleCheckOnMap(evt)}
                        className="sc-link min-h-11 text-sm"
                      >
                        Check on map
                      </button>
                    ) : (
                      <span className="text-xs text-muted">Location pin pending</span>
                    )}
                    {!hasStarted && !isSoldOut ? (
                      <Link
                        to={isAuthenticated ? destination : '/login'}
                        state={isAuthenticated ? undefined : { from: destination }}
                        className="sc-btn sc-btn-secondary min-h-11"
                      >
                        {isAuthenticated ? 'Book on Events' : 'Sign in to book'}
                      </Link>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>

          <div ref={mapRegionRef} className="sc-home-map">
            <EventLeafletMap
              events={events ?? EMPTY_EVENTS}
              userLocation={userLocation}
              selectedEventId={selectedEventId}
              focusNonce={focusNonce}
              onSelectEvent={(evt) => setSelectedEventId(evt.id)}
              actionLabel={isAuthenticated ? 'Book on Events' : 'Sign in to book'}
              actionHrefForEvent={() => (isAuthenticated ? '/events' : '/login')}
              heightClassName="h-[320px] lg:h-[440px]"
              title="Upcoming event venue map"
            />
          </div>
        </div>
      </section>

      <section
        aria-labelledby="guarantees-heading"
        className="sc-home-guarantees"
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
              Your receipt keeps the ticket price and total you paid in rupees, even if prices change.
            </p>
          </div>
          <div className="min-w-0 border-t border-ink pt-4">
            <h3 className="font-display text-lg font-bold text-ink">Row-locked seat count</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              When two people try to book the last seat, only one booking can go through.
            </p>
          </div>
          <div className="min-w-0 border-t border-ink pt-4">
            <h3 className="font-display text-lg font-bold text-ink">Pre-start cancellation</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              Cancel before the event starts and your seats go straight back on sale.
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
              Choose a city or use your location to see the closest venues first.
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
