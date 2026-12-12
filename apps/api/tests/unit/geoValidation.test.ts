import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/domain/errors.js';
import { computeHaversineDistanceKm } from '../../src/domain/geo.js';
import {
  EVENT_LOCATION_LABEL_MAX_LENGTH,
  validateCreateEventInput,
  validatePublicEventsQuery,
  validateUpdateEventInput
} from '../../src/domain/validation.js';

describe('Geo coordinates, locationLabel and public query validation', () => {
  const baseCreate = {
    code: 'GEO-1',
    name: 'Geo Concert',
    venue: 'Harbour Hall',
    category: 'concert',
    startsAt: '2027-06-01T13:00:00Z',
    ticketPriceMinor: 50000,
    capacity: 25
  };

  const baseUpdate = {
    code: 'GEO-1',
    name: 'Geo Concert',
    venue: 'Harbour Hall',
    category: 'concert',
    startsAt: '2027-06-01T13:00:00Z',
    ticketPriceMinor: 50000
  };

  it('accepts optional paired coordinates, null clearing, boundary values, and trimmed locationLabel', () => {
    const withCoords = validateCreateEventInput({
      ...baseCreate,
      latitude: 18.922,
      longitude: 72.8347,
      locationLabel: '  Colaba Waterfront, Mumbai  '
    });
    expect(withCoords.latitude).toBe(18.922);
    expect(withCoords.longitude).toBe(72.8347);
    expect(withCoords.locationLabel).toBe('Colaba Waterfront, Mumbai');

    const atBounds = validateCreateEventInput({
      ...baseCreate,
      latitude: -90,
      longitude: 180,
      locationLabel: 'x'.repeat(EVENT_LOCATION_LABEL_MAX_LENGTH)
    });
    expect(atBounds.latitude).toBe(-90);
    expect(atBounds.longitude).toBe(180);
    expect(atBounds.locationLabel).toHaveLength(EVENT_LOCATION_LABEL_MAX_LENGTH);

    const zeroOrigin = validateCreateEventInput({
      ...baseCreate,
      latitude: -0,
      longitude: 0
    });
    expect(Object.is(zeroOrigin.latitude, 0)).toBe(true);
    expect(Object.is(zeroOrigin.longitude, 0)).toBe(true);

    const clearedOnUpdate = validateUpdateEventInput({
      ...baseUpdate,
      latitude: null,
      longitude: null,
      locationLabel: null
    });
    expect(clearedOnUpdate.latitude).toBeNull();
    expect(clearedOnUpdate.longitude).toBeNull();
    expect(clearedOnUpdate.locationLabel).toBeNull();

    const omittedOnUpdate = validateUpdateEventInput(baseUpdate);
    expect(omittedOnUpdate.latitude).toBeUndefined();
    expect(omittedOnUpdate.longitude).toBeUndefined();
    expect(omittedOnUpdate.locationLabel).toBeUndefined();
  });

  it('rejects unpaired, non-finite, out-of-range coordinates, invalid locationLabel, and unknown fields', () => {
    const invalidCreates: unknown[] = [
      { ...baseCreate, latitude: 18.922 },
      { ...baseCreate, longitude: 72.8347 },
      { ...baseCreate, latitude: null },
      { ...baseCreate, longitude: null },
      { ...baseCreate, latitude: null, longitude: 72.8347 },
      { ...baseCreate, latitude: 18.922, longitude: null },
      { ...baseCreate, latitude: '18.922', longitude: '72.8347' },
      { ...baseCreate, latitude: Number.NaN, longitude: 72.8347 },
      { ...baseCreate, latitude: 18.922, longitude: Number.POSITIVE_INFINITY },
      { ...baseCreate, latitude: true, longitude: false },
      { ...baseCreate, latitude: -90.0001, longitude: 72.8347 },
      { ...baseCreate, latitude: 90.0001, longitude: 72.8347 },
      { ...baseCreate, latitude: 18.922, longitude: -180.0001 },
      { ...baseCreate, latitude: 18.922, longitude: 180.0001 },
      { ...baseCreate, locationLabel: '' },
      { ...baseCreate, locationLabel: '   ' },
      { ...baseCreate, locationLabel: 'x'.repeat(161) },
      { ...baseCreate, locationLabel: 123 },
      { ...baseCreate, latitude: 18.922, longitude: 72.8347, seatsAvailable: 25 },
      { ...baseCreate, latitude: 18.922, longitude: 72.8347, extraField: 'nope' }
    ];

    for (const payload of invalidCreates) {
      expect(() => validateCreateEventInput(payload)).toThrow(AppError);
    }

    const invalidUpdates: unknown[] = [
      { ...baseUpdate, latitude: 18.922 },
      { ...baseUpdate, longitude: null },
      { ...baseUpdate, latitude: null, longitude: 72.8347 },
      { ...baseUpdate, latitude: 95, longitude: 72.8347 },
      { ...baseUpdate, locationLabel: '   ' },
      { ...baseUpdate, extraField: 'nope' },
      { ...baseUpdate, capacity: 10 }
    ];

    for (const payload of invalidUpdates) {
      expect(() => validateUpdateEventInput(payload)).toThrow(AppError);
    }
  });

  it('validates public discovery lat/lng query parameters strictly', () => {
    expect(validatePublicEventsQuery({})).toEqual({ userLocation: null });
    expect(validatePublicEventsQuery({ lat: '', lng: '   ' })).toEqual({ userLocation: null });
    expect(validatePublicEventsQuery({ lat: ' 18.9220 ', lng: '72.8347' })).toEqual({
      userLocation: { lat: 18.922, lng: 72.8347 }
    });
    expect(validatePublicEventsQuery({ lat: '-90', lng: '180' })).toEqual({
      userLocation: { lat: -90, lng: 180 }
    });
    expect(validatePublicEventsQuery({ lat: '-0', lng: '0' })).toEqual({
      userLocation: { lat: 0, lng: 0 }
    });

    const invalidQueries: Array<Record<string, unknown>> = [
      { lat: '18.9220' },
      { lng: '72.8347' },
      { lat: '18.9220', lng: '' },
      { lat: '90.1', lng: '72.8347' },
      { lat: '-90.1', lng: '72.8347' },
      { lat: '18.9220', lng: '180.1' },
      { lat: '18.9220', lng: '-180.1' },
      { lat: 'abc', lng: '72.8347' },
      { lat: 'Infinity', lng: '72.8347' },
      { lat: 'NaN', lng: '72.8347' },
      { lat: '0x10', lng: '72.8347' },
      { lat: ['18.9', '19.0'], lng: '72.8347' }
    ];

    for (const query of invalidQueries) {
      try {
        validatePublicEventsQuery(query);
        expect.unreachable(`Expected query ${JSON.stringify(query)} to throw AppError`);
      } catch (err) {
        expect(err).toBeInstanceOf(AppError);
        const appErr = err as AppError;
        expect(appErr.statusCode).toBe(400);
        expect(appErr.code).toBe('VALIDATION_ERROR');
        expect(appErr.fieldErrors).toBeDefined();
      }
    }
  });

  it('computes Haversine distances in km rounded to 2 decimal places', () => {
    expect(
      computeHaversineDistanceKm(
        { lat: 18.922, lng: 72.8347 },
        { lat: 18.922, lng: 72.8347 }
      )
    ).toBe(0);

    // Mumbai (Colaba) -> Bengaluru (MG Road): ~842 km
    const mumbaiToBengaluru = computeHaversineDistanceKm(
      { lat: 18.922, lng: 72.8347 },
      { lat: 12.9716, lng: 77.5946 }
    );
    expect(mumbaiToBengaluru).toBeGreaterThan(835);
    expect(mumbaiToBengaluru).toBeLessThan(850);
    expect(Number(mumbaiToBengaluru.toFixed(2))).toBe(mumbaiToBengaluru);

    // Antipodal points should never produce NaN
    const antipodes = computeHaversineDistanceKm(
      { lat: 0, lng: 0 },
      { lat: 0, lng: 180 }
    );
    expect(Number.isFinite(antipodes)).toBe(true);
    expect(antipodes).toBeCloseTo(20015.09, 2);
  });
});
