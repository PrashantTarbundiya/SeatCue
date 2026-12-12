import { describe, it, expect } from 'vitest';
import {
  CITY_PRESETS,
  formatDistanceKm,
  hasCoordinates,
  haversineDistanceKm,
  sortEventsNearbyFirst
} from '../geo.ts';
import type { EventItem } from '../../types/api.ts';

function makeEvent(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: 'evt-1',
    code: 'MQ-01',
    name: 'Midnight Quartet',
    venue: 'Harbour Hall',
    category: 'concert',
    startsAt: '2099-12-20T14:00:00.000Z',
    ticketPriceMinor: 75000,
    capacity: 10,
    seatsAvailable: 5,
    ...overrides
  };
}

describe('geo utilities', () => {
  it('exposes the 6 Indian city presets with valid coordinates', () => {
    expect(CITY_PRESETS.map((c) => c.name)).toEqual([
      'Mumbai',
      'Bengaluru',
      'New Delhi',
      'Goa',
      'Chennai',
      'Kolkata'
    ]);
    for (const preset of CITY_PRESETS) {
      expect(preset.lat).toBeGreaterThanOrEqual(-90);
      expect(preset.lat).toBeLessThanOrEqual(90);
      expect(preset.lng).toBeGreaterThanOrEqual(-180);
      expect(preset.lng).toBeLessThanOrEqual(180);
      expect(preset.label.trim().length).toBeGreaterThan(0);
    }
  });

  it('computes Haversine distance rounded to 2 decimals and formats distance text', () => {
    const mumbai = CITY_PRESETS.find((c) => c.name === 'Mumbai')!;
    const bengaluru = CITY_PRESETS.find((c) => c.name === 'Bengaluru')!;

    expect(haversineDistanceKm(mumbai, mumbai)).toBe(0);
    const mumbaiToBlr = haversineDistanceKm(mumbai, bengaluru);
    expect(mumbaiToBlr).toBeGreaterThan(830);
    expect(mumbaiToBlr).toBeLessThan(860);
    expect(Number(mumbaiToBlr.toFixed(2))).toBe(mumbaiToBlr);

    expect(formatDistanceKm(0)).toBe('0.0 km away');
    expect(formatDistanceKm(12.34)).toBe('12.3 km away');
    expect(formatDistanceKm(845.19)).toBe('845.2 km away');
  });

  it('sorts pinned events nearby-first followed by unpinned events, and strips distances when location is null', () => {
    const mumbai = { lat: 18.922, lng: 72.8347 };
    const goaEvent = makeEvent({
      id: 'evt-goa',
      code: 'GOA-1',
      startsAt: '2099-12-18T14:00:00.000Z',
      latitude: 15.4989,
      longitude: 73.8165,
      locationLabel: 'Campal, Panaji, Goa'
    });
    const mumbaiEvent = makeEvent({
      id: 'evt-bom',
      code: 'BOM-1',
      startsAt: '2099-12-25T14:00:00.000Z',
      latitude: 18.925,
      longitude: 72.832,
      locationLabel: 'Colaba, Mumbai'
    });
    const unpinnedSoon = makeEvent({
      id: 'evt-unpinned',
      code: 'UNP-1',
      startsAt: '2099-12-15T14:00:00.000Z'
    });

    expect(hasCoordinates(mumbaiEvent)).toBe(true);
    expect(hasCoordinates(unpinnedSoon)).toBe(false);

    const sorted = sortEventsNearbyFirst([unpinnedSoon, goaEvent, mumbaiEvent], mumbai);
    expect(sorted.map((e) => e.id)).toEqual(['evt-bom', 'evt-goa', 'evt-unpinned']);
    expect(sorted[0]?.distanceKm).toBeLessThan(1);
    expect(sorted[1]?.distanceKm).toBeGreaterThan(350);
    expect(sorted[2]?.distanceKm).toBeUndefined();

    const reset = sortEventsNearbyFirst(sorted, null);
    expect(reset.map((e) => e.id)).toEqual(['evt-bom', 'evt-goa', 'evt-unpinned']);
    expect(reset[0]?.distanceKm).toBeUndefined();
    expect(reset[1]?.distanceKm).toBeUndefined();
  });
});
