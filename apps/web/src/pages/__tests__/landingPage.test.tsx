import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, type AuthSession } from '../../auth/AuthContext.tsx';
import { Layout } from '../../components/Layout.tsx';
import { LandingPage } from '../LandingPage.tsx';
import type { EventItem } from '../../types/api.ts';

vi.mock('leaflet', () => {
  const mapInstance = {
    setView: vi.fn().mockReturnThis(),
    fitBounds: vi.fn().mockReturnThis(),
    getZoom: vi.fn(() => 5),
    closePopup: vi.fn().mockReturnThis(),
    invalidateSize: vi.fn().mockReturnThis(),
    remove: vi.fn(),
    on: vi.fn().mockReturnThis(),
    off: vi.fn()
  };
  const layerGroupInstance = {
    addTo: vi.fn().mockReturnThis(),
    clearLayers: vi.fn()
  };
  const tileLayerInstance = { addTo: vi.fn().mockReturnThis() };
  const markerInstance = {
    addTo: vi.fn().mockReturnThis(),
    bindPopup: vi.fn().mockReturnThis(),
    setIcon: vi.fn().mockReturnThis(),
    openPopup: vi.fn().mockReturnThis(),
    on: vi.fn().mockReturnThis()
  };
  return {
    default: {
      map: vi.fn(() => mapInstance),
      tileLayer: vi.fn(() => tileLayerInstance),
      layerGroup: vi.fn(() => layerGroupInstance),
      divIcon: vi.fn((opts: unknown) => ({ options: opts })),
      latLngBounds: vi.fn((pts: unknown) => ({ pts })),
      circle: vi.fn(() => ({ addTo: vi.fn().mockReturnThis() })),
      marker: vi.fn(() => markerInstance)
    }
  };
});

function makeEvent(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: 'evt-mumbai',
    code: 'DEMO-MQ-01',
    name: 'Midnight Quartet',
    venue: 'Harbour Hall',
    category: 'concert',
    startsAt: '2099-12-20T14:00:00.000Z',
    ticketPriceMinor: 75000,
    capacity: 10,
    seatsAvailable: 3,
    latitude: 18.922,
    longitude: 72.8347,
    locationLabel: 'Colaba Waterfront, Mumbai',
    ...overrides
  };
}

function renderLanding(fetchFn: typeof fetch, initialSession: AuthSession | null = null) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <AuthProvider fetchFn={fetchFn} initialSession={initialSession}>
        <Layout>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/events" element={<h1>Upcoming events</h1>} />
            <Route path="/login" element={<h1>Sign in to SeatCue</h1>} />
            <Route path="/register" element={<h1>Create an attendee account</h1>} />
            <Route path="/bookings" element={<h1>My Bookings</h1>} />
          </Routes>
        </Layout>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('Hallmark LandingPage (/)', () => {
  const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (originalGeolocation) {
      Object.defineProperty(navigator, 'geolocation', originalGeolocation);
    } else {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  });

  it('links the featured ticket to a bookable concert with its live INR price', async () => {
    const events = [
      makeEvent({ id: 'past', name: 'Yesterday', startsAt: '2001-01-01T12:00:00Z' }),
      makeEvent({ id: 'full', name: 'Full house', seatsAvailable: 0 }),
      makeEvent({ ticketPriceMinor: 82550 })
    ];
    renderLanding(async () => Response.json({ events, userLocation: null }));

    const ticket = await screen.findByRole('link', { name: /view midnight quartet/i });
    expect(ticket).toHaveTextContent('₹825.50');
    expect(ticket).toHaveAttribute('href', '#show-evt-mumbai');
    expect(screen.getByRole('heading', { name: 'Midnight Quartet' }).closest('article'))
      .toHaveAttribute('id', 'show-evt-mumbai');
  });

  it('does not promote a sold-out concert', async () => {
    const events = [makeEvent({ seatsAvailable: 0 })];
    renderLanding(async () => Response.json({ events, userLocation: null }));
    expect(await screen.findByText('Sold out')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /view midnight quartet/i })).toBeNull();
  });

  it('renders editorial hero, public catalogue, city nearby-first sorting, and Check on map inspection', async () => {
    const user = userEvent.setup();
    const mumbaiEvt = makeEvent();
    const bengaluruEvt = makeEvent({
      id: 'evt-blr',
      code: 'DEMO-CONF-01',
      name: 'Systems Craft Summit',
      venue: 'Civic Auditorium',
      category: 'conference',
      startsAt: '2099-12-18T14:00:00.000Z',
      ticketPriceMinor: 250000,
      capacity: 120,
      seatsAvailable: 80,
      latitude: 12.9716,
      longitude: 77.5946,
      locationLabel: 'MG Road, Bengaluru'
    });

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.includes('lat=18.922')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              events: [
                { ...mumbaiEvt, distanceKm: 0 },
                { ...bengaluruEvt, distanceKm: 845.2 }
              ],
              userLocation: { lat: 18.922, lng: 72.8347 }
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            events: [bengaluruEvt, mumbaiEvt],
            userLocation: null
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });

    renderLanding(fetchMock);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/live seats/i);
    expect(screen.getByRole('link', { name: /create account/i })).toHaveAttribute('href', '/register');
    expect(screen.getAllByRole('link', { name: /^sign in$/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/price snapshot lock/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });
    expect(screen.getByText('Systems Craft Summit')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mumbai' }));

    await waitFor(() => {
      expect(screen.getByText('0.0 km away')).toBeInTheDocument();
    });
    expect(screen.getByText('845.2 km away')).toBeInTheDocument();

    const catalogueRegion = screen.getByRole('region', { name: /upcoming events/i });
    const cards = within(catalogueRegion).getAllByRole('article');
    expect(cards[0]).toHaveTextContent('Midnight Quartet');
    expect(cards[1]).toHaveTextContent('Systems Craft Summit');

    const blrCard = cards[1]!;
    await user.click(within(blrCard).getByRole('button', { name: /check on map/i }));

    const main = screen.getByRole('main');
    expect(within(main).getByText(/Systems Craft Summit at Civic Auditorium/i)).toBeInTheDocument();
    expect(within(main).getByText(/12\.9716, 77\.5946/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => {
      expect(screen.queryByText('0.0 km away')).not.toBeInTheDocument();
    });
  });

  it('uses browser geolocation when allowed and shows clear feedback when denied', async () => {
    const user = userEvent.setup();
    const mumbaiEvt = makeEvent();

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.includes('lat=18.93')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              events: [{ ...mumbaiEvt, distanceKm: 1.0 }],
              userLocation: { lat: 18.93, lng: 72.83 }
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            events: [mumbaiEvt],
            userLocation: null
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });

    const getCurrentPosition = vi
      .fn<Geolocation['getCurrentPosition']>()
      .mockImplementationOnce((success) => {
        success({
          coords: {
            latitude: 18.93,
            longitude: 72.83,
            accuracy: 10,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({})
          },
          timestamp: Date.now(),
          toJSON: () => ({})
        });
      })
      .mockImplementationOnce((_success, error) => {
        error?.({
          code: 1,
          message: 'User denied Geolocation',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3
        });
      });

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition }
    });

    renderLanding(fetchMock);

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /use my location/i }));
    await waitFor(() => {
      expect(screen.getByText('1.0 km away')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /use my location/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/permission was denied/i);
    });
  });

  it('shows signed-in navigation and Explore upcoming events CTA when authenticated', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ events: [], userLocation: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    renderLanding(fetchMock, {
      user: { id: 'u-1', email: 'asha@seatcue.local', role: 'user' },
      accessToken: 'tok-user'
    });

    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(within(nav).getByRole('link', { name: 'Events' })).toHaveAttribute('href', '/events');
    expect(within(nav).getByRole('link', { name: 'My Bookings' })).toHaveAttribute('href', '/bookings');

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /explore upcoming events/i })).toHaveAttribute(
        'href',
        '/events'
      );
    });
  });

  it('clears selectedEventId when switching cities, clicking Use my location, or clicking Reset', async () => {
    const user = userEvent.setup();
    const mumbaiEvt = makeEvent();
    const bengaluruEvt = makeEvent({
      id: 'evt-blr',
      code: 'DEMO-CONF-01',
      name: 'Systems Craft Summit',
      venue: 'Civic Auditorium',
      category: 'conference',
      startsAt: '2099-12-18T14:00:00.000Z',
      ticketPriceMinor: 250000,
      capacity: 120,
      seatsAvailable: 80,
      latitude: 12.9716,
      longitude: 77.5946,
      locationLabel: 'MG Road, Bengaluru'
    });

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.includes('lat=12.9716')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              events: [
                { ...bengaluruEvt, distanceKm: 0 },
                { ...mumbaiEvt, distanceKm: 845.2 }
              ],
              userLocation: { lat: 12.9716, lng: 77.5946 }
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (url.includes('lat=18.922')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              events: [
                { ...mumbaiEvt, distanceKm: 0 },
                { ...bengaluruEvt, distanceKm: 845.2 }
              ],
              userLocation: { lat: 18.922, lng: 72.8347 }
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            events: [mumbaiEvt, bengaluruEvt],
            userLocation: null
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });

    const getCurrentPosition = vi.fn<Geolocation['getCurrentPosition']>((success) => {
      success({
        coords: {
          latitude: 18.922,
          longitude: 72.8347,
          accuracy: 10,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({})
        },
        timestamp: Date.now(),
        toJSON: () => ({})
      });
    });

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition }
    });

    renderLanding(fetchMock);

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    const main = screen.getByRole('main');
    const catalogueRegion = screen.getByRole('region', { name: /upcoming events/i });
    const firstCards = within(catalogueRegion).getAllByRole('article');
    await user.click(within(firstCards[0]!).getByRole('button', { name: /check on map/i }));

    expect(within(main).getByText(/Midnight Quartet at Harbour Hall/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Bengaluru' }));
    await waitFor(() => {
      expect(screen.getByText(/Sorted nearest to Bengaluru/i)).toBeInTheDocument();
    });
    expect(within(main).queryByText(/Midnight Quartet at Harbour Hall/i)).not.toBeInTheDocument();
    expect(within(main).getByText(/Select a map marker or choose Check on map/i)).toBeInTheDocument();

    const blrCards = within(catalogueRegion).getAllByRole('article');
    await user.click(within(blrCards[0]!).getByRole('button', { name: /check on map/i }));
    expect(within(main).getByText(/Systems Craft Summit at Civic Auditorium/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /use my location/i }));
    await waitFor(() => {
      expect(screen.getByText(/Sorted nearest to Your current location/i)).toBeInTheDocument();
    });
    expect(within(main).queryByText(/Systems Craft Summit at Civic Auditorium/i)).not.toBeInTheDocument();
    expect(within(main).getByText(/Select a map marker or choose Check on map/i)).toBeInTheDocument();

    const gpsCards = within(catalogueRegion).getAllByRole('article');
    await user.click(within(gpsCards[0]!).getByRole('button', { name: /check on map/i }));
    expect(within(main).getByText(/Midnight Quartet at Harbour Hall/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => {
      expect(screen.queryByText(/Sorted nearest to/i)).not.toBeInTheDocument();
    });
    expect(within(main).queryByText(/Midnight Quartet at Harbour Hall/i)).not.toBeInTheDocument();
    expect(within(main).getByText(/Select a map marker or choose Check on map/i)).toBeInTheDocument();
  });
});
