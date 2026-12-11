const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short'
});

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function pad3(value: number): string {
  return String(value).padStart(3, '0');
}

/**
 * Formats a Date into an offset-aware ISO 8601 string in the browser's local timezone.
 */
export function toOffsetIsoString(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError('Cannot format invalid Date');
  }

  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  const seconds = pad2(date.getSeconds());
  const millis = pad3(date.getMilliseconds());

  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMinutes);
  const offsetHours = pad2(Math.floor(absOffset / 60));
  const offsetMins = pad2(absOffset % 60);

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}.${millis}${sign}${offsetHours}:${offsetMins}`;
}

function parseCalendarDate(dateStr: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const candidate = new Date(year, month - 1, day, 0, 0, 0, 0);

  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

/**
 * Converts a YYYY-MM-DD calendar date to local 00:00:00.000 with timezone offset.
 */
export function startOfLocalDayIso(dateStr: string): string | null {
  const parsed = parseCalendarDate(dateStr);
  if (!parsed) {
    return null;
  }
  return toOffsetIsoString(new Date(parsed.year, parsed.month - 1, parsed.day, 0, 0, 0, 0));
}

/**
 * Converts a YYYY-MM-DD calendar date to the exclusive upper bound
 * (00:00:00.000 of the following local calendar day) with timezone offset.
 */
export function startOfNextLocalDayIso(dateStr: string): string | null {
  const parsed = parseCalendarDate(dateStr);
  if (!parsed) {
    return null;
  }
  return toOffsetIsoString(new Date(parsed.year, parsed.month - 1, parsed.day + 1, 0, 0, 0, 0));
}

/**
 * Parses an HTML <input type="datetime-local"> string into an offset-aware ISO timestamp.
 */
export function parseLocalDateTimeInputToIso(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hours = Number(match[4]);
  const minutes = Number(match[5]);
  const seconds = match[6] ? Number(match[6]) : 0;

  const candidate = new Date(year, month - 1, day, hours, minutes, seconds, 0);
  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day ||
    candidate.getHours() !== hours ||
    candidate.getMinutes() !== minutes ||
    candidate.getSeconds() !== seconds
  ) {
    return null;
  }

  return toOffsetIsoString(candidate);
}

/**
 * Converts an ISO timestamp into local YYYY-MM-DDTHH:mm for <input type="datetime-local">.
 */
export function isoToLocalDateTimeInput(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }

  return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}T${pad2(parsed.getHours())}:${pad2(parsed.getMinutes())}`;
}

/**
 * SeatCue cutoff rule: an event is upcoming strictly when startsAt > now.
 */
export function isEventUpcoming(startsAtIso: string, nowMs: number = Date.now()): boolean {
  const startsMs = Date.parse(startsAtIso);
  return Number.isFinite(startsMs) && startsMs > nowMs;
}

/**
 * Formats an ISO timestamp for display with explicit local date, time, and zone.
 */
export function formatLocalDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return DATE_TIME_FORMATTER.format(parsed);
}
