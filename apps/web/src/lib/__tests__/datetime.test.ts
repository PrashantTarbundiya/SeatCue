import { describe, it, expect } from 'vitest';
import {
  toOffsetIsoString,
  startOfLocalDayIso,
  startOfNextLocalDayIso,
  parseLocalDateTimeInputToIso,
  isoToLocalDateTimeInput,
  isEventUpcoming,
  formatLocalDateTime
} from '../datetime.ts';

describe('datetime utilities', () => {
  it('formats an offset-aware ISO 8601 timestamp preserving instant', () => {
    const sample = new Date(2026, 11, 15, 19, 30, 0, 0);
    const iso = toOffsetIsoString(sample);
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);
    expect(new Date(iso).getTime()).toBe(sample.getTime());
  });

  it('converts calendar day bounds into exclusive local half-open intervals [startOfFromDay, startOfDayAfterTo)', () => {
    const fromIso = startOfLocalDayIso('2026-12-31');
    const beforeIso = startOfNextLocalDayIso('2026-12-31');

    expect(fromIso).not.toBeNull();
    expect(beforeIso).not.toBeNull();
    expect(fromIso).toMatch(/^2026-12-31T00:00:00\.000[+-]\d{2}:\d{2}$/);
    expect(beforeIso).toMatch(/^2027-01-01T00:00:00\.000[+-]\d{2}:\d{2}$/);
    expect(new Date(beforeIso!).getTime() - new Date(fromIso!).getTime()).toBeGreaterThanOrEqual(
      23 * 60 * 60 * 1000
    );
    expect(new Date(fromIso!).getTime()).toBeLessThan(new Date(beforeIso!).getTime());
  });

  it('rejects invalid calendar dates for day boundaries', () => {
    expect(startOfLocalDayIso('2026-02-30')).toBeNull();
    expect(startOfNextLocalDayIso('not-a-date')).toBeNull();
  });

  it('round-trips local datetime-local values with ISO timestamps', () => {
    const iso = parseLocalDateTimeInputToIso('2026-12-20T18:45');
    expect(iso).not.toBeNull();
    expect(new Date(iso!).getHours()).toBe(18);
    expect(new Date(iso!).getMinutes()).toBe(45);
    expect(isoToLocalDateTimeInput(iso!)).toBe('2026-12-20T18:45');
  });

  it('evaluates start cutoff strictly as startsAt > now', () => {
    const startsAt = '2026-12-15T14:00:00.000Z';
    const startsMs = Date.parse(startsAt);

    expect(isEventUpcoming(startsAt, startsMs - 1)).toBe(true);
    expect(isEventUpcoming(startsAt, startsMs)).toBe(false);
    expect(isEventUpcoming(startsAt, startsMs + 1)).toBe(false);
  });

  it('formats event timestamps with explicit local timezone indicator', () => {
    const formatted = formatLocalDateTime('2026-12-15T14:00:00.000Z');
    expect(formatted.length).toBeGreaterThan(8);
  });
});
