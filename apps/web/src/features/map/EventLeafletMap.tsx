import { ui } from '../../components/ui.ts';
import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Link } from 'react-router-dom';
import { MapPinIcon } from '../../components/Icons.tsx';
import { formatLocalDateTime } from '../../lib/datetime.ts';
import { formatDistanceKm, hasCoordinates } from '../../lib/geo.ts';
import { formatInrFromMinor } from '../../lib/money.ts';
import type { EventItem, GeoCoordinates } from '../../types/api.ts';

const DEFAULT_CENTER: [number, number] = [20.5937, 78.9629];
const DEFAULT_ZOOM = 5;
const FOCUSED_ZOOM = 13;
const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const POPUP_OPTIONS: L.PopupOptions = {
  minWidth: 210,
  maxWidth: 250,
  autoPanPaddingTopLeft: [16, 16],
  autoPanPaddingBottomRight: [16, 36]
};

export interface EventLeafletMapProps {
  events?: readonly EventItem[];
  userLocation?: GeoCoordinates | null;
  selectedEventId?: string | null;
  focusNonce?: number;
  mode?: 'view' | 'picker';
  pickedLocation?: GeoCoordinates | null;
  onSelectEvent?: (event: EventItem) => void;
  onPickCoordinates?: (lat: number, lng: number) => void;
  actionLabel?: string;
  onActionEvent?: (event: EventItem) => void;
  actionHrefForEvent?: (event: EventItem) => string;
  heightClassName?: string;
  title?: string;
  numberedPins?: boolean;
  overviewNonce?: number;
}

function createVenueIcon(isSelected: boolean, pinNumber?: number): L.DivIcon {
  if (pinNumber !== undefined) {
    return L.divIcon({
      className: isSelected ? 'sc-map-pin sc-map-pin-selected' : 'sc-map-pin',
      html: `<span class="grid size-9 place-items-center rounded-full border-2 border-paper bg-current shadow-md"><b class="font-body text-sm text-paper">${pinNumber}</b></span>`,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
      popupAnchor: [0, -15]
    });
  }
  return L.divIcon({
    className: isSelected ? 'sc-map-pin sc-map-pin-selected' : 'sc-map-pin',
    html: '<svg viewBox="0 0 24 32" width="28" height="36" aria-hidden="true"><path d="M12 1C6.48 1 2 5.48 2 11c0 7.5 10 19.5 10 19.5S22 18.5 22 11c0-5.52-4.48-10-10-10Z" fill="currentColor" stroke="var(--color-paper)" stroke-width="2"/><circle cx="12" cy="11" r="3.5" fill="var(--color-paper)"/></svg>',
    iconSize: [28, 36],
    iconAnchor: [14, 35],
    popupAnchor: [0, -18]
  });
}

function createUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'border-none bg-transparent text-accent',
    html: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="var(--color-paper)" stroke="currentColor" stroke-width="3"/><circle cx="12" cy="12" r="4" fill="currentColor"/></svg>',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    popupAnchor: [0, -12]
  });
}

function formatCoordinatePair(lat: number, lng: number): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

function createPopupElement(
  event: EventItem & { latitude: number; longitude: number },
  actionLabel?: string,
  onAction?: (evt: EventItem) => void,
  actionHref?: string
): HTMLElement {
  const root = document.createElement('div');
  root.className = 'grid gap-1 font-body text-ink wrap-anywhere';

  const title = document.createElement('p');
  title.className = 'm-0! text-sm font-bold leading-tight text-ink';
  title.textContent = event.name;
  root.appendChild(title);

  const venue = document.createElement('p');
  venue.className = 'm-0! text-xs leading-snug text-ink-2';
  venue.textContent = event.locationLabel
    ? `${event.venue}, ${event.locationLabel}`
    : event.venue;
  root.appendChild(venue);

  const coords = document.createElement('p');
  coords.className = 'm-0! font-outlier text-xs leading-snug text-ink-2 tabular-nums';
  coords.textContent = formatCoordinatePair(event.latitude, event.longitude);
  root.appendChild(coords);

  const timing = document.createElement('p');
  timing.className = 'm-0! text-xs leading-snug text-ink-2';
  timing.textContent = formatLocalDateTime(event.startsAt);
  root.appendChild(timing);

  const pricing = document.createElement('p');
  pricing.className = 'm-0! text-xs leading-snug font-semibold text-accent';
  pricing.textContent = `${formatInrFromMinor(event.ticketPriceMinor)}, ${event.seatsAvailable} of ${event.capacity} seats left`;
  root.appendChild(pricing);

  if (typeof event.distanceKm === 'number' && Number.isFinite(event.distanceKm)) {
    const dist = document.createElement('p');
    dist.className = 'm-0! text-xs font-semibold text-accent-soft-ink';
    dist.textContent = formatDistanceKm(event.distanceKm);
    root.appendChild(dist);
  }

  if (actionLabel && onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `${ui.primary} mt-1 min-h-10! text-paper!`;
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => onAction(event));
    root.appendChild(btn);
  } else if (actionLabel && actionHref) {
    const link = document.createElement('a');
    link.href = actionHref;
    link.className = 'mt-1 inline-flex cursor-pointer items-center justify-center rounded-control border border-rule bg-paper-2 px-3 py-1 text-xs font-semibold whitespace-nowrap text-ink! no-underline hover:bg-paper-3';
    link.textContent = actionLabel;
    root.appendChild(link);
  }

  return root;
}

export function EventLeafletMap({
  events = [],
  userLocation = null,
  selectedEventId = null,
  focusNonce = 0,
  mode = 'view',
  pickedLocation = null,
  onSelectEvent,
  onPickCoordinates,
  actionLabel,
  onActionEvent,
  actionHrefForEvent,
  heightClassName = 'min-h-[400px] h-[400px] lg:h-[440px]',
  numberedPins = false,
  overviewNonce = 0,
  title = 'Event venue map'
}: EventLeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markerMapRef = useRef<Map<string, L.Marker>>(new Map());
  const onSelectEventRef = useRef(onSelectEvent);
  onSelectEventRef.current = onSelectEvent;
  const onPickCoordinatesRef = useRef(onPickCoordinates);
  onPickCoordinatesRef.current = onPickCoordinates;
  const onActionEventRef = useRef(onActionEvent);
  onActionEventRef.current = onActionEvent;
  const actionHrefForEventRef = useRef(actionHrefForEvent);
  actionHrefForEventRef.current = actionHrefForEvent;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const pinnedEvents = useMemo(
    () =>
      events.filter((evt): evt is EventItem & { latitude: number; longitude: number } =>
        hasCoordinates(evt)
      ),
    [events]
  );

  const selectedEventIdRef = useRef(selectedEventId);
  selectedEventIdRef.current = selectedEventId;
  const pinnedEventsRef = useRef(pinnedEvents);
  pinnedEventsRef.current = pinnedEvents;

  const selectedEvent = useMemo(
    () => (selectedEventId ? events.find((evt) => evt.id === selectedEventId) ?? null : null),
    [events, selectedEventId]
  );

  useEffect(() => {
    const host = containerRef.current;
    if (!host) {
      return;
    }

    let map: L.Map | null = null;
    try {
      map = L.map(host, {
        zoomControl: true,
        scrollWheelZoom: false,
        fadeAnimation: false,
        zoomAnimation: false
      });
      map.setView(DEFAULT_CENTER, DEFAULT_ZOOM, { animate: false });
      L.tileLayer(OSM_TILE_URL, {
        attribution: OSM_ATTRIBUTION,
        maxZoom: 19
      }).addTo(map);

      const group = L.layerGroup().addTo(map);
      mapRef.current = map;
      layerGroupRef.current = group;

      map.on('click', (event: L.LeafletMouseEvent) => {
        if (modeRef.current !== 'picker') {
          return;
        }
        const lat = Number(event.latlng.lat.toFixed(6));
        const lng = Number(event.latlng.lng.toFixed(6));
        onPickCoordinatesRef.current?.(lat, lng);
      });
    } catch {
      mapRef.current = null;
      layerGroupRef.current = null;
    }

    const markerMap = markerMapRef.current;
    return () => {
      markerMap.clear();
      layerGroupRef.current = null;
      const instance = mapRef.current ?? map;
      mapRef.current = null;
      if (instance) {
        try {
          instance.remove();
        } catch {
          // Ignore jsdom layout teardown errors.
        }
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) {
      return;
    }

    try {
      if (typeof map.closePopup === 'function') {
        map.closePopup();
      }
      group.clearLayers();
      markerMapRef.current.clear();

      const boundsPoints: [number, number][] = [];

      if (userLocation) {
        boundsPoints.push([userLocation.lat, userLocation.lng]);
        L.circle([userLocation.lat, userLocation.lng], {
          radius: 8000,
          weight: 1.5,
          fillOpacity: 0.12,
          color: 'var(--color-accent)',
          className: 'stroke-accent fill-accent/10'
        }).addTo(group);

        const userMarker = L.marker([userLocation.lat, userLocation.lng], {
          icon: createUserLocationIcon(),
          title: 'Your selected location'
        }).addTo(group);

        const userPopup = document.createElement('p');
        userPopup.className = 'm-0! text-sm font-bold leading-tight text-ink';
        userPopup.textContent = `Search center (${formatCoordinatePair(userLocation.lat, userLocation.lng)})`;
        userMarker.bindPopup(userPopup, POPUP_OPTIONS);
      }

      if (mode === 'picker' && pickedLocation) {
        boundsPoints.push([pickedLocation.lat, pickedLocation.lng]);
        L.marker([pickedLocation.lat, pickedLocation.lng], {
          icon: createVenueIcon(true),
          title: 'Picked venue pin'
        }).addTo(group);
      }

      for (const [index, evt] of pinnedEvents.entries()) {
        const coords: [number, number] = [evt.latitude, evt.longitude];
        boundsPoints.push(coords);

        const marker = L.marker(coords, {
          icon: createVenueIcon(evt.id === selectedEventIdRef.current, numberedPins ? index + 1 : undefined),
          title: `${evt.name} at ${evt.venue}`,
          alt: `${evt.name} venue pin`
        }).addTo(group);

        const popupEl = createPopupElement(
          evt,
          actionLabel,
          onActionEventRef.current ? (chosen) => onActionEventRef.current?.(chosen) : undefined,
          actionHrefForEventRef.current ? actionHrefForEventRef.current(evt) : undefined
        );
        marker.bindPopup(popupEl, POPUP_OPTIONS);
        marker.on('click', () => {
          onSelectEventRef.current?.(evt);
        });
        markerMapRef.current.set(evt.id, marker);
      }

      if (mode === 'picker' && pickedLocation) {
        map.setView([pickedLocation.lat, pickedLocation.lng], FOCUSED_ZOOM, { animate: false });
      } else if (!selectedEventIdRef.current) {
        if (boundsPoints.length === 1) {
          map.setView(boundsPoints[0]!, FOCUSED_ZOOM, { animate: false });
        } else if (boundsPoints.length > 1) {
          map.fitBounds(L.latLngBounds(boundsPoints), {
            padding: [36, 36],
            maxZoom: FOCUSED_ZOOM,
            animate: false
          });
        } else {
          map.setView(DEFAULT_CENTER, DEFAULT_ZOOM, { animate: false });
        }
      }
    } catch {
      // Gracefully handle partial DOM environments such as jsdom.
    }
  }, [actionLabel, mode, pickedLocation, pinnedEvents, userLocation, numberedPins, overviewNonce]);

  useEffect(() => {
    const map = mapRef.current;
    try {
      // Keep the pin numbers aligned with the nearby or chronological list.
      pinnedEvents.forEach((event, index) => {
        const marker = markerMapRef.current.get(event.id);
        marker?.setIcon(createVenueIcon(event.id === selectedEventId, numberedPins ? index + 1 : undefined));
      });
      if (!selectedEventId && map && typeof map.closePopup === 'function') {
        map.closePopup();
      }
    } catch {
      // Ignore partial DOM failures in jsdom.
    }
  }, [selectedEventId, pinnedEvents, numberedPins]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedEventId) {
      return;
    }

    const target = pinnedEventsRef.current.find((evt) => evt.id === selectedEventId);
    if (!target) {
      return;
    }

    try {
      if (typeof map.invalidateSize === 'function') {
        map.invalidateSize({ animate: false, pan: false });
      }
      const currentZoom = typeof map.getZoom === 'function' ? map.getZoom() : DEFAULT_ZOOM;
      const targetZoom = Math.max(currentZoom, FOCUSED_ZOOM);
      map.setView([target.latitude, target.longitude], targetZoom, { animate: false });
      const marker = markerMapRef.current.get(target.id);
      marker?.openPopup();
    } catch {
      // Ignore layout failures in non-browser DOMs.
    }
  }, [focusNonce, selectedEventId]);

  const selectedHasCoords = selectedEvent ? hasCoordinates(selectedEvent) : false;

  return (
    <div className="sc-leaflet-map isolate [&_.sc-map-pin]:text-ink [&_.sc-map-pin-selected]:text-accent! [&_.leaflet-container]:font-body! [&_.leaflet-container]:bg-paper-2! [&_.leaflet-bar]:rounded-control! [&_.leaflet-bar]:overflow-hidden [&_.leaflet-popup-content-wrapper]:rounded-card! [&_.leaflet-popup-content-wrapper]:border [&_.leaflet-popup-content-wrapper]:shadow-none! [&_.leaflet-popup-content]:min-w-[210px] [&_.leaflet-control-attribution_a]:text-ink! [&_.leaflet-control-attribution_a]:underline [&_.leaflet-marker-icon:focus-visible]:outline-2 min-w-0 w-full overflow-hidden rounded-card border border-rule bg-paper">
      <div
        ref={containerRef}
        role="region"
        aria-label={title}
        data-testid="leaflet-map-canvas"
        className={`w-full min-w-0 bg-paper-2 ${mode === 'view' ? 'min-h-[400px] ' : ''}${heightClassName}`}
      />

      <div
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-3 border-t border-rule bg-paper-2 px-4 py-3 text-xs text-ink-2"
      >
        {mode === 'picker' ? (
          pickedLocation ? (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <MapPinIcon className="h-4 w-4 shrink-0 text-accent" />
              <span className="font-semibold text-ink">Pinned venue coordinates:</span>
              <span className="font-outlier text-ink tabular-nums">
                {formatCoordinatePair(pickedLocation.lat, pickedLocation.lng)}
              </span>
              <span className="text-muted">Click the map to reposition.</span>
            </div>
          ) : (
            <div className="flex min-w-0 items-center gap-2">
              <MapPinIcon className="h-4 w-4 shrink-0 text-muted" />
              <span>Click anywhere on the map to drop a venue pin, or pick a city preset.</span>
            </div>
          )
        ) : selectedEvent ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold text-ink">
                {selectedEvent.name} at {selectedEvent.venue}
              </p>
              {selectedHasCoords && selectedEvent.latitude !== undefined && selectedEvent.longitude !== undefined ? (
                <p className="text-ink-2">
                  {selectedEvent.locationLabel ? `${selectedEvent.locationLabel}, ` : ''}
                  <span className="font-outlier tabular-nums">
                    {formatCoordinatePair(selectedEvent.latitude, selectedEvent.longitude)}
                  </span>
                  {typeof selectedEvent.distanceKm === 'number'
                    ? `, ${formatDistanceKm(selectedEvent.distanceKm)}`
                    : ''}
                </p>
              ) : (
                <p className="text-muted">No coordinates pinned for this venue yet.</p>
              )}
            </div>

            {actionLabel && onActionEvent ? (
              <button
                type="button"
                onClick={() => onActionEvent(selectedEvent)}
                className={`${ui.secondary} min-h-9! px-3! py-1! shrink-0`}
              >
                {actionLabel}
              </button>
            ) : actionLabel && actionHrefForEvent ? (
              <Link
                to={actionHrefForEvent(selectedEvent)}
                className={`${ui.secondary} min-h-9! px-3! py-1! shrink-0`}
              >
                {actionLabel}
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <MapPinIcon className="h-4 w-4 shrink-0 text-accent" />
              <span>
                {pinnedEvents.length} of {events.length}{' '}
                {events.length === 1 ? 'event' : 'events'} pinned. Select a map marker or choose
                Check on map to inspect exact coordinates.
              </span>
            </div>
            {userLocation ? (
              <span className="font-outlier text-ink tabular-nums">
                Center: {formatCoordinatePair(userLocation.lat, userLocation.lng)}
              </span>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
