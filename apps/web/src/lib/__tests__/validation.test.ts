import { describe, it, expect } from 'vitest';
import {
  EVENT_CATEGORIES,
  LIMITS,
  validateAuthFields,
  validateEventForm,
  validatePositiveWholeNumber,
  validateFilterRange,
  getSafeReturnPath
} from '../validation.ts';

describe('validation utilities', () => {
  it('enforces exact email and password bounds matching API contract', () => {
    expect(LIMITS.emailMax).toBe(254);
    expect(LIMITS.passwordMin).toBe(8);
    expect(LIMITS.passwordMax).toBe(128);

    expect(validateAuthFields('user@example.com', 'Secret123!')).toEqual({});
    expect(validateAuthFields('invalid-email', 'Secret123!')).toHaveProperty('email');
    expect(validateAuthFields('a@b..c', 'Secret123!')).toHaveProperty('email');
    expect(validateAuthFields('a@.b.c', 'Secret123!')).toHaveProperty('email');
    expect(validateAuthFields('a@b.c.', 'Secret123!')).toHaveProperty('email');
    expect(validateAuthFields('a'.repeat(250) + '@b.com', 'Secret123!')).toHaveProperty('email');
    expect(validateAuthFields('user@example.com', 'short')).toHaveProperty('password');
    expect(validateAuthFields('user@example.com', '        ')).toHaveProperty('password');
    expect(validateAuthFields('user@example.com', 'x'.repeat(129))).toHaveProperty('password');
  });

  it('validates event create and edit fields within shared API bounds', () => {
    expect(EVENT_CATEGORIES).toEqual(['concert', 'conference', 'sports', 'theatre', 'other']);

    const validCreate = validateEventForm(
      {
        code: ' mq-01 ',
        name: 'Midnight Quartet',
        venue: 'Harbour Hall',
        category: 'concert',
        startsAtLocal: '2099-12-20T19:30',
        ticketPriceInr: '0',
        capacity: '0'
      },
      'create',
      Date.parse('2026-01-01T00:00:00Z')
    );
    expect(validCreate.errors).toEqual({});
    expect(validCreate.parsed).toMatchObject({
      code: 'MQ-01',
      name: 'Midnight Quartet',
      venue: 'Harbour Hall',
      category: 'concert',
      ticketPriceMinor: 0,
      capacity: 0
    });

    const invalid = validateEventForm(
      {
        code: 'c'.repeat(33),
        name: ' ',
        venue: 'v'.repeat(161),
        category: 'invalid',
        startsAtLocal: '2020-01-01T10:00',
        ticketPriceInr: '10000000.01',
        capacity: '-1'
      },
      'create',
      Date.parse('2026-01-01T00:00:00Z')
    );
    expect(Object.keys(invalid.errors)).toEqual(
      expect.arrayContaining([
        'code',
        'name',
        'venue',
        'category',
        'startsAtLocal',
        'ticketPriceInr',
        'capacity'
      ])
    );
  });

  it('validates positive whole numbers for ticket bookings and add-seats', () => {
    expect(validatePositiveWholeNumber('2', 'Tickets')).toEqual({ ok: true, value: 2 });
    expect(validatePositiveWholeNumber('2147483647', 'Seats')).toEqual({
      ok: true,
      value: 2_147_483_647
    });
    expect(validatePositiveWholeNumber('0', 'Tickets').ok).toBe(false);
    expect(validatePositiveWholeNumber('-2', 'Tickets').ok).toBe(false);
    expect(validatePositiveWholeNumber('1.5', 'Tickets').ok).toBe(false);
    expect(validatePositiveWholeNumber('2147483648', 'Seats').ok).toBe(false);
  });

  it('validates reversed date and price filter ranges', () => {
    const reversed = validateFilterRange({
      fromDate: '2026-12-20',
      toDate: '2026-12-19',
      minPrice: '900',
      maxPrice: '500'
    });
    expect(reversed.errors).toHaveProperty('dateRange');
    expect(reversed.errors).toHaveProperty('priceRange');

    const sameDayAndPrice = validateFilterRange({
      fromDate: '2026-12-20',
      toDate: '2026-12-20',
      minPrice: '750',
      maxPrice: '750'
    });
    expect(sameDayAndPrice.errors).toEqual({});
    expect(sameDayAndPrice.minPriceMinor).toBe(75000);
    expect(sameDayAndPrice.maxPriceMinor).toBe(75000);
  });

  it('sanitizes return paths to safe internal destinations only', () => {
    expect(getSafeReturnPath('/bookings')).toBe('/bookings');
    expect(getSafeReturnPath('/events?category=concert')).toBe('/events?category=concert');
    expect(getSafeReturnPath('https://evil.example/phish')).toBe('/events');
    expect(getSafeReturnPath('//evil.example')).toBe('/events');
    expect(getSafeReturnPath('/\\evil')).toBe('/events');
    expect(getSafeReturnPath('/login')).toBe('/events');
    expect(getSafeReturnPath('/register')).toBe('/events');
    expect(getSafeReturnPath(undefined)).toBe('/events');
  });

  it('validates optional paired coordinates and locationLabel on event form without adding empty keys', () => {
    const base = {
      code: 'GEO-01',
      name: 'Coastal Jazz',
      venue: 'Harbour Hall',
      category: 'concert',
      startsAtLocal: '2099-12-20T19:30',
      ticketPriceInr: '750',
      capacity: '20'
    };
    const now = Date.parse('2026-01-01T00:00:00Z');

    const blankGeo = validateEventForm(
      { ...base, latitude: '', longitude: '', locationLabel: '' },
      'create',
      now
    );
    expect(blankGeo.errors).toEqual({});
    expect(blankGeo.parsed).not.toHaveProperty('latitude');
    expect(blankGeo.parsed).not.toHaveProperty('longitude');
    expect(blankGeo.parsed).not.toHaveProperty('locationLabel');

    const unpairedGeo = validateEventForm(
      { ...base, latitude: '18.922', longitude: '', locationLabel: 'Mumbai' },
      'create',
      now
    );
    expect(unpairedGeo.errors.longitude).toMatch(/both latitude and longitude/i);

    const outOfRange = validateEventForm(
      { ...base, latitude: '95', longitude: '181', locationLabel: 'Too Far' },
      'create',
      now
    );
    expect(outOfRange.errors.latitude).toMatch(/-90 and 90/i);
    expect(outOfRange.errors.longitude).toMatch(/-180 and 180/i);

    const validGeo = validateEventForm(
      { ...base, latitude: '18.9220', longitude: '72.8347', locationLabel: ' Colaba, Mumbai ' },
      'create',
      now
    );
    expect(validGeo.errors).toEqual({});
    expect(validGeo.parsed).toMatchObject({
      latitude: 18.922,
      longitude: 72.8347,
      locationLabel: 'Colaba, Mumbai'
    });

    const clearedEdit = validateEventForm(
      { ...base, latitude: '', longitude: '', locationLabel: '' },
      'edit',
      now,
      undefined,
      { hadCoordinates: true, hadLocationLabel: true }
    );
    expect(clearedEdit.errors).toEqual({});
    expect(clearedEdit.parsed?.latitude).toBeNull();
    expect(clearedEdit.parsed?.longitude).toBeNull();
    expect(clearedEdit.parsed?.locationLabel).toBeNull();
  });
});
