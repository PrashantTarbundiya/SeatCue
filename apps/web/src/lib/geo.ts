import type { EventItem, GeoCoordinates } from '../types/api.ts';

export interface CityPreset extends GeoCoordinates {
  id: string;
  name: string;
  label: string;
}

export const CITY_PRESETS: readonly CityPreset[] = [
  {
    id: 'mumbai',
    name: 'Mumbai',
    label: 'Colaba Waterfront, Mumbai',
    lat: 18.922,
    lng: 72.8347
  },
  {
    id: 'bengaluru',
    name: 'Bengaluru',
    label: 'MG Road, Bengaluru',
    lat: 12.9716,
    lng: 77.5946
  },
  {
    id: 'new-delhi',
    name: 'New Delhi',
    label: 'India Gate Precinct, New Delhi',
    lat: 28.6129,
    lng: 77.2295
  },
  {
    id: 'goa',
    name: 'Goa',
    label: 'Campal, Panaji, Goa',
    lat: 15.4989,
    lng: 73.8165
  },
  {
    id: 'chennai',
    name: 'Chennai',
    label: 'Alwarpet, Chennai',
    lat: 13.0545,
    lng: 80.2584
  },
  {
    id: 'kolkata',
    name: 'Kolkata',
    label: 'Maidan, Kolkata',
    lat: 22.5448,
    lng: 88.3426
  }
];

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function hasCoordinates(
  event: Pick<EventItem, 'latitude' | 'longitude'>
): event is { latitude: number; longitude: number } {
  return (
    typeof event.latitude === 'number' &&
    Number.isFinite(event.latitude) &&
    typeof event.longitude === 'number' &&
    Number.isFinite(event.longitude)
  );
}

/**
 * Computes spherical Haversine distance in kilometers, rounded to 2 decimal places.
 */
export function haversineDistanceKm(from: GeoCoordinates, to: GeoCoordinates): number {
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);
  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(lat1) * Math.cos(lat2) * sinHalfLng * sinHalfLng;
  const clampedA = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
  const rawKm = EARTH_RADIUS_KM * c;

  return Math.round((rawKm + Number.EPSILON) * 100) / 100;
}

export function formatDistanceKm(distanceKm: number): string {
  const safeKm = Number.isFinite(distanceKm) && distanceKm >= 0 ? distanceKm : 0;
  return `${safeKm.toFixed(1)} km away`;
}

/**
 * Sorts pinned events nearest-first when userLocation is provided, leaving
 * unpinned events after pinned events in deterministic (startsAt, id) order.
 */
export function sortEventsNearbyFirst(
  events: readonly EventItem[],
  userLocation: GeoCoordinates | null
): EventItem[] {
  if (!userLocation) {
    return events.map((event) => {
      const rest = { ...event };
      delete rest.distanceKm;
      return rest;
    });
  }

  const enriched: EventItem[] = events.map((event) => {
    if (hasCoordinates(event)) {
      return {
        ...event,
        distanceKm: haversineDistanceKm(userLocation, {
          lat: event.latitude,
          lng: event.longitude
        })
      };
    }
    const rest = { ...event };
    delete rest.distanceKm;
    return rest;
  });

  enriched.sort((a, b) => {
    const aPinned = a.distanceKm !== undefined;
    const bPinned = b.distanceKm !== undefined;
    if (aPinned !== bPinned) {
      return aPinned ? -1 : 1;
    }
    if (aPinned && bPinned && a.distanceKm !== b.distanceKm) {
      return a.distanceKm! - b.distanceKm!;
    }
    const startDiff = Date.parse(a.startsAt) - Date.parse(b.startsAt);
    if (startDiff !== 0) {
      return startDiff;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return enriched;
}
