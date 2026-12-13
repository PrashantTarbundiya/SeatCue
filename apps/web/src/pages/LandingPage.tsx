import { TicketDate } from '../components/TicketDate.tsx';
import { ui } from '../components/ui.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import { CalendarIcon, MapPinIcon, TicketIcon } from '../components/Icons.tsx';
import { BookingGuide } from '../features/home/BookingGuide.tsx';
import { FeaturedTicket } from '../features/home/FeaturedTicket.tsx';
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
  const [nextCursor, setNextCursor] = useState<string>();
  const [refreshNonce, setRefreshNonce] = useState(0);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const mapRegionRef = useRef<HTMLDivElement | null>(null);

  const deadlines = useMemo(() => (events ?? []).map((e) => e.startsAt), [events]);
  const nowMs = useNow(deadlines);

  const fetchPublicCatalogue = useCallback(async (cursor?: string) => {
    if (!cursor) setNextCursor(undefined);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    setIsLoading(true);
    setLoadError(null);

    try {
      const response = await api.getPublicEvents(userLocation ?? undefined, {
        page: true, cursor, signal: controller.signal
      });
      if (controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }
      setEvents(previous => cursor ? [...(previous ?? []), ...response.events] : response.events);
      setNextCursor(response.nextCursor);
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

  const featured = useMemo(() => {
    if (loadError || !events) return EMPTY_EVENTS;
    const bookable = events.filter((event) =>
      event.seatsAvailable > 0 && isEventUpcoming(event.startsAt, nowMs)
    );
    const concert = bookable.find((event) => event.category === 'concert');
    return concert ? [concert, ...bookable.filter((event) => event !== concert)] : bookable;
  }, [events, loadError, nowMs]);

  const pinNumbers = useMemo(() => {
    const pinned = (events ?? EMPTY_EVENTS).filter(hasCoordinates);
    return new Map(pinned.map((event, index) => [event.id, index + 1]));
  }, [events]);

  return (
    <div className="grid grid-cols-1 gap-[clamp(2.25rem,4vw,4rem)] [&_h2]:min-w-0 [&_h2]:text-[clamp(1.65rem,3vw,2.75rem)] [&_h2]:leading-[1.12] [&_h2]:font-bold [&_h2]:tracking-display [&_h2]:wrap-break-word">
      <section
        aria-labelledby="landing-hero-heading"
        className="isolate grid grid-cols-1 items-center gap-5 overflow-hidden rounded-[1.25rem] bg-accent-soft px-5 py-7 sm:p-8 md:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)] md:p-[clamp(1.5rem,3.6vw,3.25rem)]"
      >
        <div className="min-w-0">
          <h1
            id="landing-hero-heading"
            className="min-w-0 text-[clamp(1.6rem,8.1vw,3.5rem)] leading-[1.04] font-bold tracking-[-0.065em] wrap-break-word md:text-[clamp(2.25rem,5.6vw,5.25rem)]"
          >
            <span className="inline-flex items-center gap-[0.2em] motion-safe:transition-[opacity,translate] motion-safe:duration-700 motion-safe:ease-out motion-safe:starting:translate-y-4 motion-safe:starting:opacity-0">
              Live seats,
              <svg viewBox="0 0 80 80" className="size-[0.8em] text-accent motion-safe:transition-transform motion-safe:duration-[1200ms] motion-safe:ease-out motion-safe:hover:rotate-90 motion-safe:starting:-rotate-180" aria-hidden="true">
                {Array.from({ length: 6 }, (_, index) => (
                  <rect key={index} x="35" y="1" width="10" height="78" transform={`rotate(${30 * index} 40 40)`} fill="currentColor" />
                ))}
              </svg>
            </span>{' '}
            <span className="block motion-safe:transition-[opacity,translate] motion-safe:delay-75 motion-safe:duration-700 motion-safe:ease-out motion-safe:starting:translate-y-4 motion-safe:starting:opacity-0">
              <span className="md:block">locked ticket</span>{' '}
              <span className="relative inline-block">
                prices
                <svg viewBox="0 0 240 18" fill="none" aria-hidden="true" className="absolute -bottom-[0.09em] left-0 w-full origin-left text-accent motion-safe:transition-transform motion-safe:delay-300 motion-safe:duration-700 motion-safe:ease-out motion-safe:starting:scale-x-0">
                  <path d="M3 14Q99 -3 237 8Q145 8 56 16" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </span>
          </h1>
          <p className="mt-5 max-w-[38ch] text-sm leading-relaxed text-accent-soft-ink sm:mt-6 sm:text-[clamp(1rem,1.3vw,1.2rem)]">
            Find nearby events and see how many seats are still available.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-1 sm:mt-6">
            {isAuthenticated ? (
              <Link to="/events" className={`${ui.primary} min-h-12! max-sm:w-full max-sm:px-2!`}>
                <TicketIcon className="size-5" /> Explore upcoming events
              </Link>
            ) : (
              <a href="#nearby-catalogue" className={`${ui.primary} min-h-12! max-sm:w-full max-sm:px-2!`}>
                <TicketIcon className="size-5" /> Explore upcoming events
              </a>
            )}
            <Link to={isAuthenticated ? '/bookings' : '/register'} className={`${ui.link} inline-flex min-h-10 items-center text-sm max-sm:mx-auto`}>
              {isAuthenticated ? 'My Bookings' : 'Create account'}
            </Link>
          </div>
        </div>
        <FeaturedTicket events={featured} />
      </section>

      <section id="nearby-catalogue" className="scroll-my-4" aria-labelledby="landing-events-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 id="landing-events-heading" className="max-sm:text-[clamp(1.3rem,6.35vw,1.65rem)]!">
            {userLocation ? 'Upcoming events sorted nearby' : 'Upcoming events'}
          </h2>
          {events && events.length > 0 ? (
            <p className="text-sm font-semibold text-ink-2 tabular-nums max-lg:sr-only" aria-live="polite">
              Showing {events.length} {events.length === 1 ? 'event' : 'events'}
            </p>
          ) : null}
          <a href="#venue-map" className={`${ui.link} inline-flex min-h-10 items-center gap-1.5 text-sm lg:hidden`}>
            <MapPinIcon className="size-4 text-accent" /> Venue map
          </a>
        </div>

        <div className="mb-5 sm:max-lg:[&_button]:px-2! sm:max-lg:[&_button]:text-[0.8125rem]">
          <LocationToolbar
            variant="catalogue"
            userLocation={userLocation}
            activeCityId={activeCityId}
            locationLabel={locationLabel}
            isLocating={isLocating}
            locationError={locationError}
            onRequestBrowserLocation={handleRequestBrowserLocation}
            onSelectCity={handleSelectCity}
            onReset={handleResetLocation}
            extraControls={
              <a href="#venue-map" className={`${ui.button} ml-auto border-paper/40 text-paper hover:border-paper max-lg:hidden`}>
                <MapPinIcon className="size-4 text-accent-soft" /> Venue map
              </a>
            }
          />
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-7">
          <div className="min-w-0 space-y-3 self-start">
            {isLoading && events === null ? (
              <div role="status" className={`${ui.card} p-8 text-center text-sm text-ink-2`}>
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
                    className={ui.danger}
                  >
                    Retry
                  </button>
                }
              >
                <span>{loadError}</span>
              </FeedbackBanner>
            ) : null}

            {!isLoading && !loadError && events !== null && events.length === 0 ? (
              <div className={`${ui.card} p-8 text-center`}>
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
                  className="group grid scroll-my-4 grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-3.5 rounded-card border border-rule bg-paper p-4 wrap-anywhere transition-colors hover:border-accent focus-within:border-accent target:border-accent target:bg-paper-2 data-[selected=true]:border-accent data-[selected=true]:bg-paper-2 sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(7.5rem,auto)] sm:gap-x-5 sm:p-5 motion-safe:transition-[border-color,background-color,translate,opacity] motion-safe:duration-300 motion-safe:ease-out motion-safe:starting:translate-y-3 motion-safe:starting:opacity-0"
                  data-selected={selectedEventId === evt.id}
                >
                  <div className="rounded-control bg-accent-soft py-3 text-accent-soft-ink transition-colors group-target:bg-ink group-target:text-accent-soft group-data-[selected=true]:bg-ink group-data-[selected=true]:text-accent-soft">
                    <TicketDate startsAt={evt.startsAt} />
                  </div>
                  <div className="grid min-w-0 gap-2 text-sm text-ink-2 wrap-anywhere [&_svg]:size-4 [&_svg]:text-accent [&_p]:flex [&_p]:items-baseline [&_p]:gap-2 [&_svg]:mt-0.5 [&_svg]:shrink-0 [&_svg]:self-start">
                    <p className="flex-wrap text-[0.8125rem] font-semibold text-accent [&_span]:text-xs [&_span]:font-normal">
                      {formatCategoryLabel(evt.category)}
                      <span className="font-outlier text-muted">{evt.code}</span>
                    </p>
                    <h3 className="text-[clamp(1.125rem,1.6vw,1.5rem)] leading-tight font-bold tracking-tight text-ink">{evt.name}</h3>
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
                  <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-ink-2 tabular-nums sm:col-auto sm:grid sm:justify-items-end">
                    <strong className="text-[clamp(1.125rem,1.6vw,1.5rem)] leading-tight tracking-tight text-ink max-sm:mr-auto">
                      <span className="sr-only">Ticket price </span>{formatInrFromMinor(evt.ticketPriceMinor)}
                    </strong>
                    <span className={`${ui.tag} ${status === 'Available' ? 'bg-accent-soft text-accent-soft-ink' : 'bg-warning-soft text-warning-soft-ink'}`}>
                      {status}
                    </span>
                    <span>{evt.seatsAvailable} of {evt.capacity} seats left</span>
                  </div>
                  <div className="col-span-full flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-rule pt-3">
                    {hasCoordinates(evt) ? (
                      <button
                        type="button"
                        onClick={() => handleCheckOnMap(evt)}
                        aria-controls="venue-map"
                        aria-pressed={selectedEventId === evt.id}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control text-sm font-semibold hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                      >
                        <span aria-hidden="true" className="grid size-7 place-items-center rounded-full bg-ink text-xs text-paper transition-colors group-data-[selected=true]:bg-accent">
                          {pinNumbers.get(evt.id)}
                        </span>
                        Check on map
                      </button>
                    ) : (
                      <span className="text-xs text-muted">Location pin pending</span>
                    )}
                    {!hasStarted && !isSoldOut ? (
                      <Link
                        to={isAuthenticated ? destination : '/login'}
                        state={isAuthenticated ? undefined : { from: destination }}
                        className={`${ui.primary} max-sm:grow`}
                      >
                        {isAuthenticated ? 'Book on Events' : 'Sign in to book'}
                      </Link>
                    ) : null}
                  </div>
                </article>
              );
            })}
            {nextCursor && (
              <button type="button" disabled={isLoading} className={`${ui.secondary} w-full`}
                onClick={() => void fetchPublicCatalogue(nextCursor)}>
                {isLoading ? 'Loading…' : 'Load more events'}
              </button>
            )}
          </div>

          <div ref={mapRegionRef} id="venue-map" tabIndex={-1} className="min-w-0 scroll-my-4 self-start rounded-card focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus lg:sticky lg:top-4">
            <EventLeafletMap
              events={events ?? EMPTY_EVENTS}
              userLocation={userLocation}
              selectedEventId={selectedEventId}
              focusNonce={focusNonce}
              onSelectEvent={(evt) => setSelectedEventId(evt.id)}
              actionLabel={isAuthenticated ? 'Book on Events' : 'Sign in to book'}
              actionHrefForEvent={() => (isAuthenticated ? '/events' : '/login')}
              numberedPins
              heightClassName="min-h-0! h-[clamp(19rem,54svh,31rem)]"
              title="Upcoming event venue map"
            />
          </div>
        </div>
      </section>

      <BookingGuide />

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-ink pt-8 pb-4 text-sm text-ink-2">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-ink"><TicketIcon className="size-6 text-accent" />SeatCue</p>
          <p className="mt-1 text-xs text-muted">
            Live events and ticket booking.
          </p>
        </div>

        <nav aria-label="Footer" className="flex flex-wrap items-center gap-4">
          <Link to="/" className={`${ui.link} whitespace-nowrap text-sm`}>
            Home
          </Link>
          {isAuthenticated ? (
            <>
              <Link to="/events" className={`${ui.link} whitespace-nowrap text-sm`}>
                Events
              </Link>
              <Link to="/bookings" className={`${ui.link} whitespace-nowrap text-sm`}>
                My Bookings
              </Link>
            </>
          ) : (
            <>
              <Link to="/login" className={`${ui.link} whitespace-nowrap text-sm`}>
                Sign in
              </Link>
              <Link to="/register" className={`${ui.link} whitespace-nowrap text-sm`}>
                Register
              </Link>
            </>
          )}
        </nav>
      </footer>
    </div>
  );
}
