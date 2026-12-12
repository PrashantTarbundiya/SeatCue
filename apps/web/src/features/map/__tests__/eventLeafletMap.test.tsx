import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { EventLeafletMap } from '../EventLeafletMap.tsx';
import type { EventItem } from '../../../types/api.ts';

const mockLeafletState = vi.hoisted(() => {
  const clickHandlers: Array<(event: { latlng: { lat: number; lng: number } }) => void> = [];
  const markerClicks = new Map<string, () => void>();
  const openedPopups: string[] = [];

  const mapInstance = {
    setView: vi.fn().mockReturnThis(),
    fitBounds: vi.fn().mockReturnThis(),
    getZoom: vi.fn(() => 5),
    remove: vi.fn(),
    on: vi.fn((eventName: string, cb: (event: { latlng: { lat: number; lng: number } }) => void) => {
      if (eventName === 'click') {
        clickHandlers.push(cb);
      }
      return mapInstance;
    }),
    off: vi.fn()
  };

  const layerGroupInstance = {
    addTo: vi.fn().mockReturnThis(),
    clearLayers: vi.fn()
  };

  const tileLayerInstance = {
    addTo: vi.fn().mockReturnThis()
  };

  return {
    clickHandlers,
    markerClicks,
    openedPopups,
    mapInstance,
    layerGroupInstance,
    tileLayerInstance,
    reset() {
      clickHandlers.length = 0;
      markerClicks.clear();
      openedPopups.length = 0;
      mapInstance.setView.mockClear();
      mapInstance.fitBounds.mockClear();
      mapInstance.remove.mockClear();
      mapInstance.on.mockClear();
      layerGroupInstance.clearLayers.mockClear();
    }
  };
});

vi.mock('leaflet', () => {
  const map = vi.fn(() => mockLeafletState.mapInstance);
  const tileLayer = vi.fn(() => mockLeafletState.tileLayerInstance);
  const layerGroup = vi.fn(() => mockLeafletState.layerGroupInstance);
  const divIcon = vi.fn((opts: unknown) => ({ options: opts }));
  const latLngBounds = vi.fn((pts: unknown) => ({ pts }));
  const circle = vi.fn(() => ({
    addTo: vi.fn().mockReturnThis()
  }));
  const marker = vi.fn((latlng: [number, number], opts?: { title?: string }) => {
    const title = opts?.title ?? `${latlng[0]},${latlng[1]}`;
    const m = {
      addTo: vi.fn().mockReturnThis(),
      bindPopup: vi.fn().mockReturnThis(),
      openPopup: vi.fn(() => {
        mockLeafletState.openedPopups.push(title);
        return m;
      }),
      on: vi.fn((ev: string, cb: () => void) => {
        if (ev === 'click') {
          mockLeafletState.markerClicks.set(title, cb);
        }
        return m;
      })
    };
    return m;
  });

  return {
    default: {
      map,
      tileLayer,
      layerGroup,
      divIcon,
      latLngBounds,
      circle,
      marker
    }
  };
});

function makeEvent(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: 'evt-mumbai',
    code: 'MQ-01',
    name: 'Midnight Quartet',
    venue: 'Harbour Hall',
    category: 'concert',
    startsAt: '2099-12-20T14:00:00.000Z',
    ticketPriceMinor: 75000,
    capacity: 10,
    seatsAvailable: 4,
    latitude: 18.922,
    longitude: 72.8347,
    locationLabel: 'Colaba Waterfront, Mumbai',
    distanceKm: 1.4,
    ...overrides
  };
}

describe('EventLeafletMap component', () => {
  beforeEach(() => {
    mockLeafletState.reset();
  });

  it('mounts and destroys Leaflet map cleanly, renders Ink markers/popups, and focuses selected venue on focusNonce', async () => {
    const user = userEvent.setup();
    const onActionEvent = vi.fn();
    const mumbaiEvt = makeEvent();
    const bengaluruEvt = makeEvent({
      id: 'evt-blr',
      code: 'CONF-01',
      name: 'Systems Craft Summit',
      venue: 'Civic Auditorium',
      latitude: 12.9716,
      longitude: 77.5946,
      locationLabel: 'MG Road, Bengaluru',
      distanceKm: 845.2
    });

    const { rerender, unmount } = render(
      <MemoryRouter>
        <EventLeafletMap
          events={[mumbaiEvt, bengaluruEvt]}
          userLocation={{ lat: 18.92, lng: 72.83 }}
          selectedEventId={null}
          focusNonce={0}
          actionLabel="View event"
          onActionEvent={onActionEvent}
        />
      </MemoryRouter>
    );

    expect(screen.getByRole('region', { name: /venue map/i })).toBeInTheDocument();
    expect(screen.getByText(/2 of 2 events pinned/i)).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <EventLeafletMap
          events={[mumbaiEvt, bengaluruEvt]}
          userLocation={{ lat: 18.92, lng: 72.83 }}
          selectedEventId={bengaluruEvt.id}
          focusNonce={1}
          actionLabel="View event"
          onActionEvent={onActionEvent}
        />
      </MemoryRouter>
    );

    expect(mockLeafletState.mapInstance.setView).toHaveBeenCalledWith(
      [12.9716, 77.5946],
      13,
      expect.objectContaining({ animate: expect.any(Boolean) })
    );
    expect(mockLeafletState.openedPopups).toContain('Systems Craft Summit at Civic Auditorium');
    expect(screen.getByText(/Civic Auditorium/)).toBeInTheDocument();
    expect(screen.getByText(/MG Road, Bengaluru/)).toBeInTheDocument();
    expect(screen.getByText(/12\.9716, 77\.5946/)).toBeInTheDocument();
    expect(screen.getByText(/845\.2 km away/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'View event' }));
    expect(onActionEvent).toHaveBeenCalledWith(bengaluruEvt);

    unmount();
    expect(mockLeafletState.mapInstance.remove).toHaveBeenCalledTimes(1);
  });

  it('supports picker mode by forwarding clicked map coordinates to onPickCoordinates', () => {
    const onPickCoordinates = vi.fn();

    render(
      <MemoryRouter>
        <EventLeafletMap
          mode="picker"
          pickedLocation={{ lat: 18.922, lng: 72.8347 }}
          onPickCoordinates={onPickCoordinates}
        />
      </MemoryRouter>
    );

    expect(screen.getByText(/18\.9220, 72\.8347/)).toBeInTheDocument();
    expect(mockLeafletState.clickHandlers).toHaveLength(1);

    mockLeafletState.clickHandlers[0]!({
      latlng: { lat: 15.4989123, lng: 73.8165432 }
    });

    expect(onPickCoordinates).toHaveBeenCalledWith(15.498912, 73.816543);
  });
});
