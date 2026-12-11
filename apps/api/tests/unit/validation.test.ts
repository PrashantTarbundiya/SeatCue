import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/domain/errors.js';
import {
  calculateBookingTotalMinor,
  isEventUpcoming,
  isUuid,
  normalizeEmail,
  normalizeEventCode,
  parseOffsetIsoDateTime,
  validateAddSeatsInput,
  validateBookEventInput,
  validateCreateEventInput,
  validateEventSearchQuery,
  validateLoginInput,
  validateRegisterInput,
  validateUpdateEventInput,
  validateUuidParam
} from '../../src/domain/validation.js';

describe('Domain validation, normalization, money math and time cutoff', () => {
  it('normalizes email and event code while preserving password characters', () => {
    expect(normalizeEmail('  Asha.Rao@SeatCue.LOCAL  ')).toBe('asha.rao@seatcue.local');
    expect(normalizeEventCode('  mq-001  ')).toBe('MQ-001');

    const reg = validateRegisterInput({
      email: '  Asha@SeatCue.local ',
      password: ' Pass With Spaces 123 '
    });
    expect(reg).toEqual({
      email: 'asha@seatcue.local',
      password: ' Pass With Spaces 123 '
    });
  });

  it('enforces email and password bounds and rejects unknown register/login fields', () => {
    const valid254Email = `${'a'.repeat(240)}@seatcue.local`;
    expect(valid254Email.length).toBe(254);
    expect(validateRegisterInput({ email: valid254Email, password: 'ValidPassword1!' }).email).toBe(
      valid254Email
    );

    const tooLong255Email = `${'a'.repeat(241)}@seatcue.local`;
    expect(tooLong255Email.length).toBe(255);
    expect(() =>
      validateRegisterInput({ email: tooLong255Email, password: 'ValidPassword1!' })
    ).toThrow(AppError);

    expect(() => validateRegisterInput({ email: 'not-an-email', password: 'ValidPassword1!' })).toThrow(
      AppError
    );
    expect(() => validateRegisterInput({ email: 'a@b..c', password: 'ValidPassword1!' })).toThrow(
      AppError
    );
    expect(() => validateRegisterInput({ email: 'a@b.com', password: '        ' })).toThrow(AppError);
    expect(() => validateRegisterInput({ email: 'a@b.com', password: '1234567' })).toThrow(AppError);
    expect(() => validateRegisterInput({ email: 'a@b.com', password: 'a'.repeat(129) })).toThrow(
      AppError
    );
    expect(() =>
      validateRegisterInput({ email: 'a@b.com', password: 'ValidPassword1!', role: 'admin' })
    ).toThrow(AppError);

    expect(validateRegisterInput({ email: 'a@b.com', password: 'a'.repeat(128) }).password.length).toBe(
      128
    );

    // Login allows short non-blank passwords so wrong passwords reach credential verification (401)
    expect(validateLoginInput({ email: '  USER@Example.com ', password: 'wrong' })).toEqual({
      email: 'user@example.com',
      password: 'wrong'
    });
    expect(() => validateLoginInput({ email: 'user@example.com', password: '   ' })).toThrow(AppError);
    expect(() =>
      validateLoginInput({ email: 'user@example.com', password: 'secret', role: 'admin' })
    ).toThrow(AppError);
  });

  it('validates event payloads strictly and rejects unknown write fields or bad numbers', () => {
    const validCreate = validateCreateEventInput({
      code: '  jazz-26 ',
      name: '  Midnight Quartet  ',
      venue: '  Harbour Hall  ',
      category: 'concert',
      startsAt: '2027-06-01T18:30:00+05:30',
      ticketPriceMinor: 0,
      capacity: 0
    });
    expect(validCreate.code).toBe('JAZZ-26');
    expect(validCreate.name).toBe('Midnight Quartet');
    expect(validCreate.venue).toBe('Harbour Hall');
    expect(validCreate.startsAt.toISOString()).toBe('2027-06-01T13:00:00.000Z');
    expect(validCreate.ticketPriceMinor).toBe(0);
    expect(validCreate.capacity).toBe(0);

    const base = {
      code: 'E-1',
      name: 'Show',
      venue: 'Hall',
      category: 'concert',
      startsAt: '2027-06-01T13:00:00Z',
      ticketPriceMinor: 75000,
      capacity: 100
    };

    expect(() => validateCreateEventInput({ ...base, category: 'CONCERT' })).toThrow(AppError);
    expect(() => validateCreateEventInput({ ...base, category: 'festival' })).toThrow(AppError);
    expect(() => validateCreateEventInput({ ...base, code: 'x'.repeat(33) })).toThrow(AppError);
    expect(() => validateCreateEventInput({ ...base, name: 'x'.repeat(121) })).toThrow(AppError);
    expect(() => validateCreateEventInput({ ...base, venue: 'x'.repeat(161) })).toThrow(AppError);
    expect(() => validateCreateEventInput({ ...base, ticketPriceMinor: '75000' })).toThrow(AppError);
    expect(() => validateCreateEventInput({ ...base, ticketPriceMinor: 750.5 })).toThrow(AppError);
    expect(() => validateCreateEventInput({ ...base, ticketPriceMinor: -1 })).toThrow(AppError);
    expect(() => validateCreateEventInput({ ...base, ticketPriceMinor: 1_000_000_001 })).toThrow(
      AppError
    );
    expect(() => validateCreateEventInput({ ...base, capacity: true })).toThrow(AppError);
    expect(() => validateCreateEventInput({ ...base, capacity: 2_147_483_648 })).toThrow(AppError);
    expect(() => validateCreateEventInput({ ...base, seatsAvailable: 50 })).toThrow(AppError);
    expect(() => validateCreateEventInput(null)).toThrow(AppError);
    expect(() => validateCreateEventInput([])).toThrow(AppError);

    expect(() =>
      validateUpdateEventInput({
        code: 'E-1',
        name: 'Show',
        venue: 'Hall',
        category: 'theatre',
        startsAt: '2027-06-01T13:00:00Z',
        ticketPriceMinor: 1_000_000_000,
        capacity: 10
      })
    ).toThrow(AppError);

    expect(
      validateUpdateEventInput({
        code: 'e-1',
        name: 'Show',
        venue: 'Hall',
        category: 'theatre',
        startsAt: '2027-06-01T13:00:00Z',
        ticketPriceMinor: 1_000_000_000
      }).code
    ).toBe('E-1');
  });

  it('validates tickets and add-seats quantities and prevents BigInt safe-integer overflow', () => {
    expect(validateBookEventInput({ tickets: 1 })).toEqual({ tickets: 1 });
    expect(validateBookEventInput({ tickets: 2_147_483_647 })).toEqual({ tickets: 2_147_483_647 });
    expect(() => validateBookEventInput({ tickets: 0 })).toThrow(AppError);
    expect(() => validateBookEventInput({ tickets: -2 })).toThrow(AppError);
    expect(() => validateBookEventInput({ tickets: 1.5 })).toThrow(AppError);
    expect(() => validateBookEventInput({ tickets: '2' })).toThrow(AppError);
    expect(() => validateBookEventInput({ tickets: true })).toThrow(AppError);
    expect(() => validateBookEventInput({ tickets: 2_147_483_648 })).toThrow(AppError);
    expect(() => validateBookEventInput({ tickets: 2, unitPriceMinor: 100 })).toThrow(AppError);

    expect(validateAddSeatsInput({ seats: 50 })).toEqual({ seats: 50 });
    expect(() => validateAddSeatsInput({ seats: 0 })).toThrow(AppError);
    expect(() => validateAddSeatsInput({ seats: 2_147_483_648 })).toThrow(AppError);
    expect(() => validateAddSeatsInput({ seats: 50, capacity: 100 })).toThrow(AppError);

    // BigInt exact money math and overflow boundary
    expect(calculateBookingTotalMinor(75000, 2)).toBe(150000);
    expect(calculateBookingTotalMinor(0, 500)).toBe(0);
    expect(calculateBookingTotalMinor(1_000_000_000, 9_007_199)).toBe(9_007_199_000_000_000);
    expect(() => calculateBookingTotalMinor(1_000_000_000, 9_007_200)).toThrow(AppError);
    expect(() => calculateBookingTotalMinor(1_000_000_000, 10_000_000)).toThrow(AppError);
  });

  it('parses offset-aware ISO 8601 timestamps and rejects naive or calendar-invalid dates', () => {
    expect(parseOffsetIsoDateTime('2026-12-25T18:30:00Z')?.toISOString()).toBe(
      '2026-12-25T18:30:00.000Z'
    );
    expect(parseOffsetIsoDateTime('2026-12-25T18:30:00+05:30')?.toISOString()).toBe(
      '2026-12-25T13:00:00.000Z'
    );
    expect(parseOffsetIsoDateTime('2024-02-29T10:00:00Z')?.toISOString()).toBe(
      '2024-02-29T10:00:00.000Z'
    );

    // Naive and calendar-invalid dates must fail
    expect(parseOffsetIsoDateTime('2026-12-25T18:30:00')).toBeNull();
    expect(parseOffsetIsoDateTime('2026-12-25')).toBeNull();
    expect(parseOffsetIsoDateTime('2026-02-29T10:00:00Z')).toBeNull();
    expect(parseOffsetIsoDateTime('2026-02-30T10:00:00Z')).toBeNull();
    expect(parseOffsetIsoDateTime('2026-04-31T10:00:00+05:30')).toBeNull();
    expect(parseOffsetIsoDateTime('2026-13-01T10:00:00Z')).toBeNull();
    expect(parseOffsetIsoDateTime('2026-01-01T24:00:00Z')).toBeNull();
    expect(parseOffsetIsoDateTime('2026-01-01T10:00:00+24:00')).toBeNull();
    expect(parseOffsetIsoDateTime('0000-01-01T00:00:00Z')).toBeNull();
    expect(parseOffsetIsoDateTime('0000-12-31T23:59:59+05:30')).toBeNull();
    expect(parseOffsetIsoDateTime('0001-01-01T00:00:00+05:30')).toBeNull();
    expect(parseOffsetIsoDateTime('0050-06-01T12:00:00Z')?.toISOString()).toBe(
      '0050-06-01T12:00:00.000Z'
    );
  });

  it('validates search query parameters, ranges and UUID parameters', () => {
    expect(isUuid('11111111-1111-1111-1111-111111111111')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(() => validateUuidParam('bad-id', 'id')).toThrow(AppError);
    expect(validateUuidParam('550e8400-e29b-41d4-a716-446655440000', 'id')).toBe(
      '550e8400-e29b-41d4-a716-446655440000'
    );

    const parsed = validateEventSearchQuery({
      name: '  Quartet_% ',
      venue: ' Harbour ',
      category: 'CONCERT',
      startsFrom: '2026-12-01T00:00:00+05:30',
      startsBefore: '2026-12-02T00:00:00+05:30',
      minPriceMinor: '0',
      maxPriceMinor: '100000'
    });
    expect(parsed.name).toBe('Quartet_%');
    expect(parsed.venue).toBe('Harbour');
    expect(parsed.category).toBe('concert');
    expect(parsed.minPriceMinor).toBe(0);
    expect(parsed.maxPriceMinor).toBe(100000);

    // Equal or reversed time bounds and reversed price ranges fail with fieldErrors
    expect(() =>
      validateEventSearchQuery({
        startsFrom: '2026-12-01T05:30:00+05:30',
        startsBefore: '2026-12-01T00:00:00Z'
      })
    ).toThrow(AppError);

    expect(() =>
      validateEventSearchQuery({
        minPriceMinor: '500',
        maxPriceMinor: '100'
      })
    ).toThrow(AppError);

    expect(() => validateEventSearchQuery({ startsFrom: '2026-12-01T00:00:00' })).toThrow(AppError);
    expect(() => validateEventSearchQuery({ minPriceMinor: '-5' })).toThrow(AppError);
    expect(() => validateEventSearchQuery({ maxPriceMinor: '12.5' })).toThrow(AppError);
  });

  it('enforces strict sampledNow < startsAt cutoff logic', () => {
    const startsAt = new Date('2026-12-25T13:00:00.000Z');
    expect(isEventUpcoming(startsAt, new Date('2026-12-25T12:59:59.999Z'))).toBe(true);
    expect(isEventUpcoming(startsAt, new Date('2026-12-25T13:00:00.000Z'))).toBe(false);
    expect(isEventUpcoming(startsAt, new Date('2026-12-25T13:00:00.001Z'))).toBe(false);
  });
});
