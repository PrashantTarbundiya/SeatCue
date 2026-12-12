import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/domain/errors.js';
import { validateAdminBookingsQuery } from '../../src/domain/validation.js';
import type { AdminBookingDto } from '../../src/repositories/bookingRepository.js';
import { computeAdminBookingsSummary } from '../../src/services/bookingService.js';

describe('validateAdminBookingsQuery & computeAdminBookingsSummary', () => {
  it('accepts empty, trimmed, uppercase UUID eventId and valid status filters', () => {
    expect(validateAdminBookingsQuery({})).toEqual({});
    expect(validateAdminBookingsQuery({ eventId: '   ', status: '' })).toEqual({});

    expect(
      validateAdminBookingsQuery({
        eventId: '  550E8400-E29B-41D4-A716-446655440000 ',
        status: ' confirmed '
      })
    ).toEqual({
      eventId: '550e8400-e29b-41d4-a716-446655440000',
      status: 'confirmed'
    });

    expect(validateAdminBookingsQuery({ status: 'cancelled' })).toEqual({
      status: 'cancelled'
    });
  });

  it('rejects invalid eventId and status with 400 VALIDATION_ERROR and fieldErrors', () => {
    try {
      validateAdminBookingsQuery({ eventId: 'not-a-uuid', status: 'pending' });
      expect.unreachable('Expected validation error');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      const appError = error as AppError;
      expect(appError.statusCode).toBe(400);
      expect(appError.code).toBe('VALIDATION_ERROR');
      expect(appError.fieldErrors?.eventId).toBeDefined();
      expect(appError.fieldErrors?.status).toBeDefined();
    }

    expect(() => validateAdminBookingsQuery({ status: 'CONFIRMED' })).toThrow(AppError);
    expect(() => validateAdminBookingsQuery({ eventId: ['a', 'b'] })).toThrow(AppError);
    expect(() => validateAdminBookingsQuery({ status: ['confirmed', 'cancelled'] })).toThrow(
      AppError
    );
  });

  it('computes summary totals excluding cancelled bookings and rejects BigInt overflow', () => {
    const baseEvent = {
      id: '11111111-1111-1111-1111-111111111111',
      code: 'MQ-001',
      name: 'Midnight Quartet',
      venue: 'Harbour Hall',
      startsAt: '2027-04-02T13:00:00.000Z'
    };

    const sampleBookings: AdminBookingDto[] = [
      {
        id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        userId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        customerEmail: 'asha@seatcue.local',
        eventId: baseEvent.id,
        tickets: 2,
        unitPriceMinor: 75000,
        totalPriceMinor: 150000,
        bookedAt: '2027-04-01T10:00:00.000Z',
        status: 'confirmed',
        cancelledAt: null,
        event: baseEvent
      },
      {
        id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
        userId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
        customerEmail: 'dev@seatcue.local',
        eventId: baseEvent.id,
        tickets: 3,
        unitPriceMinor: 75000,
        totalPriceMinor: 225000,
        bookedAt: '2027-04-01T09:00:00.000Z',
        status: 'cancelled',
        cancelledAt: '2027-04-01T09:30:00.000Z',
        event: baseEvent
      },
      {
        id: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
        userId: 'ffffffff-ffff-ffff-ffff-ffffffffffff',
        customerEmail: 'meera@seatcue.local',
        eventId: baseEvent.id,
        tickets: 4,
        unitPriceMinor: 50000,
        totalPriceMinor: 200000,
        bookedAt: '2027-04-01T08:00:00.000Z',
        status: 'confirmed',
        cancelledAt: null,
        event: baseEvent
      }
    ];

    expect(computeAdminBookingsSummary(sampleBookings)).toEqual({
      totalBookings: 3,
      confirmedBookings: 2,
      cancelledBookings: 1,
      confirmedTickets: 6,
      confirmedRevenueMinor: 350000
    });

    const overflowingBookings: AdminBookingDto[] = [
      {
        ...sampleBookings[0]!,
        tickets: 1,
        totalPriceMinor: Number.MAX_SAFE_INTEGER
      },
      {
        ...sampleBookings[2]!,
        tickets: 1,
        totalPriceMinor: 1
      }
    ];
    expect(() => computeAdminBookingsSummary(overflowingBookings)).toThrow(
      /exceeds safe integer range/
    );
  });
});
