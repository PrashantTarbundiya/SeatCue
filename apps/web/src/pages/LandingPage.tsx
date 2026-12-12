import { TicketDate } from '../components/TicketDate.tsx';
import { ui } from '../components/ui.ts';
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
    <time className="grid justify-items-center text-center font-outlier text-[0.95rem] leading-tight text-accent [&_strong]:font-display [&_strong]:text-[1.625rem] [&_strong]:leading-none [&_strong]:tracking-display sm:[&_strong]:text-[2rem]" dateTime={startsAt} title={formatLocalDateTime(startsAt)}>
      <strong>{day.format(date)}</strong>
      {month.format(date)}
    </time>
  );
}

function FeaturedTicket({ event }: { event?: EventItem }) {
  const poster = <img src={jazzPoster} alt="" width="1796" height="876" fetchPriority="high" />;
  if (!event) {
    return <div className="group relative block overflow-hidden rounded-card bg-ink text-paper no-underline">{poster}</div>;
  }

  const city = event.locationLabel?.split(',').at(-1)?.trim();
  const price = formatInrFromMinor(event.ticketPriceMinor);
  return (
    <a
      href={`#show-${event.id}`}
      aria-label={`View ${event.name}, ${event.venue}, ${formatLocalDateTime(event.startsAt)}, ${price}`}
      className="group relative block overflow-hidden rounded-card bg-ink text-paper no-underline"
    >
      {poster}
      <div className="relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 p-4 before:absolute before:-top-3 before:-left-3 before:size-6 before:rounded-full before:bg-paper after:absolute after:-top-3 after:-right-3 after:size-6 after:rounded-full after:bg-paper sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:gap-[clamp(0.65rem,1.4vw,1.5rem)] sm:px-[clamp(1.25rem,2vw,2rem)] sm:py-5 [&_time]:row-span-2 [&_time]:border-r [&_time]:border-dashed [&_time]:border-muted [&_time]:pr-3 [&_time]:text-accent-soft sm:[&_time]:row-span-1 sm:[&_time]:pr-5">
        <ShowDate startsAt={event.startsAt} />
        <div className="grid gap-1 wrap-anywhere [&_strong]:text-[clamp(1rem,1.45vw,1.375rem)] [&_strong]:leading-tight [&_strong]:tracking-tight [&_span]:text-[0.8125rem] [&_span]:text-paper-3 sm:[&_span]:text-sm group-hover:[&_strong]:underline group-focus-visible:[&_strong]:underline">
          <strong>{event.name} in {city || event.venue}</strong>
          <span>{city && `${event.venue}, `}{time.format(new Date(event.startsAt))}</span>
        </div>
        <span className="text-[0.9375rem] leading-tight font-bold tracking-tight text-accent-soft sm:text-[clamp(1rem,1.45vw,1.375rem)] sm:text-paper">{price}</span>
        <svg className="text-accent-soft motion-safe:transition-transform motion-safe:group-hover:translate-x-1 max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1" width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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
    <div className="grid grid-cols-1 gap-[clamp(2rem,4vw,4rem)] **:wrap-break-word [&_h2]:text-[clamp(1.6rem,3vw,2.75rem)] [&_h2]:font-bold [&_h2]:leading-[1.15] [&_h2]:tracking-display">
      <section aria-labelledby="landing-hero-heading" className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,43fr)_minmax(0,57fr)] lg:gap-[3vw] lg:pt-4">
        <div>
          <h1 id="landing-hero-heading" className="max-w-[16ch] text-[clamp(2.1rem,10.4vw,3.5rem)] leading-[1.02] font-bold tracking-[-0.055em]! text-balance sm:text-[clamp(3rem,8.4vw,4.25rem)] lg:max-w-none lg:text-[clamp(3rem,5.7vw,5.25rem)]">
            Live seats, <span className="lg:block">locked ticket</span> prices
          </h1>
          <p className="my-4 max-w-[42ch] text-[clamp(1rem,1.35vw,1.25rem)] text-ink-2 lg:mt-5 lg:mb-7">
            Find nearby events and see how many seats are still available.
          </p>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 sm:gap-3">
            {isAuthenticated ? (
              <>
                <Link to="/events" className={`${ui.primary} max-sm:w-full`}>
                  <TicketIcon /> Explore upcoming events
                </Link>
                <Link to="/bookings" className={ui.secondary}>
                  My Bookings
                </Link>
              </>
            ) : (
              <>
                <a href="#nearby-catalogue" className={`${ui.primary} max-sm:w-full`}>
                  <TicketIcon /> Explore upcoming events
                </a>
                <Link to="/register" className={`${ui.secondary} max-sm:border-none max-sm:bg-transparent max-sm:px-0!`}>
                  Create account
                </Link>
                <Link to="/login" className={`${ui.link} text-sm`}>
                  Sign in
                </Link>
              </>
            )}
          </div>
        </div>

        <FeaturedTicket event={featured} />
      </section>

      <section id="nearby-catalogue" className="scroll-my-4 border-t border-ink pt-[clamp(1.5rem,2.6vw,2.5rem)]" aria-labelledby="landing-events-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 id="landing-events-heading">
            {userLocation ? 'Upcoming events sorted nearby' : 'Upcoming events'}
          </h2>
          {events && events.length > 0 ? (
            <p className="text-sm font-semibold text-ink-2 tabular-nums">
              Showing {events.length} {events.length === 1 ? 'event' : 'events'}
            </p>
          ) : null}
        </div>

        <div className={`${ui.cities} mt-3 mb-4 sm:mt-4 sm:mb-6`}>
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

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-[clamp(2rem,4vw,4rem)]">
          <div className="self-start border-b border-rule">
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
                  className="grid scroll-my-4 grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-3.5 border-t border-rule py-5 target:border-accent target:bg-paper-2 data-[selected=true]:border-accent data-[selected=true]:bg-paper-2 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto] sm:gap-x-5 sm:px-1 sm:py-6"
                  data-selected={selectedEventId === evt.id}
                >
                  <div className="rounded-control bg-accent-soft py-3 text-accent-soft-ink">
                    <TicketDate startsAt={evt.startsAt} />
                  </div>
                  <div className="grid gap-2 text-sm text-ink-2 wrap-anywhere [&_p]:flex [&_p]:items-baseline [&_p]:gap-2 [&_svg]:mt-0.5 [&_svg]:shrink-0 [&_svg]:self-start">
                    <p className="flex-wrap text-[0.8125rem] font-semibold [&_span]:text-xs [&_span]:font-normal">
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
                  <div className="col-span-full flex flex-wrap items-baseline gap-x-3 gap-y-1.5 text-[0.8125rem] text-ink-2 tabular-nums sm:col-auto sm:grid sm:justify-items-end sm:gap-2 [&>span:first-of-type]:font-semibold">
                    <strong className="text-[clamp(1.125rem,1.6vw,1.5rem)] leading-tight tracking-tight text-ink max-sm:mr-auto"><span className="sr-only">Ticket price </span>{formatInrFromMinor(evt.ticketPriceMinor)}</strong>
                    <span className={status === 'Available' ? 'text-accent' : 'text-warning-soft-ink'}>
                      {status}
                    </span>
                    <span>{evt.seatsAvailable} of {evt.capacity} seats left</span>
                  </div>
                  <div className="col-span-full flex flex-wrap items-center justify-between gap-2 sm:col-start-2">
                    {hasCoordinates(evt) ? (
                      <button
                        type="button"
                        onClick={() => handleCheckOnMap(evt)}
                        className={`${ui.link} min-h-11 text-sm`}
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
                        className={ui.secondary}
                      >
                        {isAuthenticated ? 'Book on Events' : 'Sign in to book'}
                      </Link>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>

          <div ref={mapRegionRef} className="scroll-my-4 self-start lg:sticky lg:top-4">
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
        className="rounded-card bg-accent-soft p-[clamp(1.5rem,3.5vw,3.5rem)] text-accent-soft-ink"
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
              Your receipt keeps your original ticket price and total in rupees, even if prices change.
            </p>
          </div>
          <div className="min-w-0 border-t border-ink pt-4">
            <h3 className="font-display text-lg font-bold text-ink">One booking for the last seat</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              If two people request the same last seat, only one gets a confirmation.
            </p>
          </div>
          <div className="min-w-0 border-t border-ink pt-4">
            <h3 className="font-display text-lg font-bold text-ink">Cancel before the show</h3>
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
        <ol className="grid gap-6 rounded-card bg-ink p-6 text-paper sm:grid-cols-3 sm:gap-8 sm:p-9">
          <li className="grid content-start gap-2 border-t border-dashed border-paper/30 pt-4">
            <span className="font-outlier text-sm text-accent-soft">01</span>
            <h3 className="text-lg leading-tight font-bold tracking-tight">
              Find a venue
            </h3>
            <p className="text-sm leading-relaxed text-paper-3">
              Choose a city or use your location to see the closest venues first.
            </p>
          </li>
          <li className="grid content-start gap-2 border-t border-dashed border-paper/30 pt-4">
            <span className="font-outlier text-sm text-accent-soft">02</span>
            <h3 className="text-lg leading-tight font-bold tracking-tight">
              Reserve your seats
            </h3>
            <p className="text-sm leading-relaxed text-paper-3">
              Choose how many tickets you need. Review the total and confirm your reservation or pay with Razorpay when available.
            </p>
          </li>
          <li className="grid content-start gap-2 border-t border-dashed border-paper/30 pt-4">
            <span className="font-outlier text-sm text-accent-soft">03</span>
            <h3 className="text-lg leading-tight font-bold tracking-tight">
              Keep your receipt
            </h3>
            <p className="text-sm leading-relaxed text-paper-3">
              Find your reference in My Bookings. You can cancel before the event starts.
            </p>
          </li>
        </ol>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-ink pt-8 pb-4 text-sm text-ink-2">
        <div className="min-w-0">
          <p className="font-display text-base font-bold text-ink">SeatCue</p>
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
