import { parseLocalDateTimeInputToIso, startOfLocalDayIso, startOfNextLocalDayIso } from './datetime.ts';
import { MAX_TICKET_PRICE_MINOR, parseInrToMinor, type ParseResult } from './money.ts';

export const EVENT_CATEGORIES = ['concert', 'conference', 'sports', 'theatre', 'other'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const LIMITS = {
  emailMin: 1,
  emailMax: 254,
  passwordMin: 8,
  passwordMax: 128,
  codeMin: 1,
  codeMax: 32,
  nameMin: 1,
  nameMax: 120,
  venueMin: 1,
  venueMax: 160,
  locationLabelMax: 160,
  ticketPriceMinorMin: 0,
  ticketPriceMinorMax: MAX_TICKET_PRICE_MINOR,
  capacityMin: 0,
  capacityMax: 2_147_483_647,
  ticketsMin: 1,
  ticketsMax: 2_147_483_647,
  addSeatsMin: 1,
  addSeatsMax: 2_147_483_647
} as const;

const EMAIL_PATTERN = /^[^\s@]+@(?:[^\s@.]+\.)+[^\s@.]+$/;

export interface AuthFieldErrors {
  email?: string;
  password?: string;
}

export function validateAuthFields(email: string, password: string): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const normalizedEmail = email.trim().toLowerCase();

  if (normalizedEmail.length < LIMITS.emailMin || normalizedEmail.length > LIMITS.emailMax) {
    errors.email = `Email must be between ${LIMITS.emailMin} and ${LIMITS.emailMax} characters.`;
  } else if (!EMAIL_PATTERN.test(normalizedEmail)) {
    errors.email = 'Enter a valid email address.';
  }

  if (password.trim().length === 0) {
    errors.password = 'Password cannot be blank.';
  } else if (password.length < LIMITS.passwordMin || password.length > LIMITS.passwordMax) {
    errors.password = `Password must be between ${LIMITS.passwordMin} and ${LIMITS.passwordMax} characters.`;
  }

  return errors;
}

export function isEventCategory(value: string): value is EventCategory {
  return (EVENT_CATEGORIES as readonly string[]).includes(value);
}

export interface EventFormValues {
  code: string;
  name: string;
  venue: string;
  category: string;
  startsAtLocal: string;
  ticketPriceInr: string;
  capacity: string;
  latitude?: string;
  longitude?: string;
  locationLabel?: string;
}

export type EventFormField = keyof EventFormValues;
export type EventFormErrors = Partial<Record<EventFormField, string>>;

export interface EventFormGeoState {
  hadCoordinates?: boolean;
  hadLocationLabel?: boolean;
}

export interface ParsedEventPayload {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  ticketPriceMinor: number;
  capacity?: number;
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
}

const COORDINATE_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

function parseCoordinateInput(
  raw: string,
  label: string,
  min: number,
  max: number
): ParseResult<number> {
  if (!COORDINATE_PATTERN.test(raw)) {
    return { ok: false, error: `${label} must be a number between ${min} and ${max}.` };
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) {
    return { ok: false, error: `${label} must be a number between ${min} and ${max}.` };
  }
  return { ok: true, value: num === 0 ? 0 : num };
}

export function validateWholeNumberInRange(
  raw: string,
  label: string,
  min: number,
  max: number
): ParseResult<number> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: `${label} is required.` };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: `${label} must be a whole number.` };
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return {
      ok: false,
      error: `${label} must be between ${min.toLocaleString('en-IN')} and ${max.toLocaleString('en-IN')}.`
    };
  }

  return { ok: true, value: parsed };
}

export function validatePositiveWholeNumber(raw: string, label: string): ParseResult<number> {
  return validateWholeNumberInRange(raw, label, LIMITS.ticketsMin, LIMITS.ticketsMax);
}

export function validateEventForm(
  values: EventFormValues,
  mode: 'create' | 'edit',
  nowMs: number = Date.now(),
  preservedStartsAtIso?: string,
  geoState?: EventFormGeoState
): { errors: EventFormErrors; parsed?: ParsedEventPayload } {
  const errors: EventFormErrors = {};

  const code = values.code.trim().toUpperCase();
  if (code.length < LIMITS.codeMin || code.length > LIMITS.codeMax) {
    errors.code = `Event code must be between ${LIMITS.codeMin} and ${LIMITS.codeMax} characters.`;
  }

  const name = values.name.trim();
  if (name.length < LIMITS.nameMin || name.length > LIMITS.nameMax) {
    errors.name = `Event name must be between ${LIMITS.nameMin} and ${LIMITS.nameMax} characters.`;
  }

  const venue = values.venue.trim();
  if (venue.length < LIMITS.venueMin || venue.length > LIMITS.venueMax) {
    errors.venue = `Venue must be between ${LIMITS.venueMin} and ${LIMITS.venueMax} characters.`;
  }

  if (!isEventCategory(values.category)) {
    errors.category = 'Choose a valid event category.';
  }

  const startsAtIso =
    preservedStartsAtIso ?? parseLocalDateTimeInputToIso(values.startsAtLocal);
  if (!startsAtIso) {
    errors.startsAtLocal = 'Enter a valid local date and time.';
  } else if (Date.parse(startsAtIso) <= nowMs) {
    errors.startsAtLocal = 'Start date and time must be in the future.';
  }

  const priceResult = parseInrToMinor(values.ticketPriceInr);
  if (!priceResult.ok) {
    errors.ticketPriceInr = priceResult.error;
  }

  let capacityValue: number | undefined;
  if (mode === 'create') {
    const capResult = validateWholeNumberInRange(
      values.capacity,
      'Starting capacity',
      LIMITS.capacityMin,
      LIMITS.capacityMax
    );
    if (!capResult.ok) {
      errors.capacity = capResult.error;
    } else {
      capacityValue = capResult.value;
    }
  }

  const rawLat = (values.latitude ?? '').trim();
  const rawLng = (values.longitude ?? '').trim();
  const rawLocationLabel = (values.locationLabel ?? '').trim();

  let latitudeValue: number | null | undefined;
  let longitudeValue: number | null | undefined;

  if (rawLat.length > 0 && rawLng.length === 0) {
    errors.longitude = 'Provide both latitude and longitude together.';
  } else if (rawLng.length > 0 && rawLat.length === 0) {
    errors.latitude = 'Provide both latitude and longitude together.';
  }

  if (rawLat.length > 0) {
    const latRes = parseCoordinateInput(rawLat, 'Latitude', -90, 90);
    if (!latRes.ok) {
      errors.latitude = latRes.error;
    } else {
      latitudeValue = latRes.value;
    }
  }

  if (rawLng.length > 0) {
    const lngRes = parseCoordinateInput(rawLng, 'Longitude', -180, 180);
    if (!lngRes.ok) {
      errors.longitude = lngRes.error;
    } else {
      longitudeValue = lngRes.value;
    }
  }

  if (rawLat.length === 0 && rawLng.length === 0 && mode === 'edit' && geoState?.hadCoordinates) {
    latitudeValue = null;
    longitudeValue = null;
  }

  let locationLabelValue: string | null | undefined;
  if (rawLocationLabel.length > LIMITS.locationLabelMax) {
    errors.locationLabel = `Location label must be between 1 and ${LIMITS.locationLabelMax} characters.`;
  } else if (rawLocationLabel.length > 0) {
    locationLabelValue = rawLocationLabel;
  } else if (mode === 'edit' && geoState?.hadLocationLabel) {
    locationLabelValue = null;
  }

  if (Object.keys(errors).length > 0 || !startsAtIso || !priceResult.ok || !isEventCategory(values.category)) {
    return { errors };
  }

  return {
    errors,
    parsed: {
      code,
      name,
      venue,
      category: values.category,
      startsAt: startsAtIso,
      ticketPriceMinor: priceResult.value,
      ...(mode === 'create' ? { capacity: capacityValue } : {}),
      ...(latitudeValue !== undefined && longitudeValue !== undefined
        ? { latitude: latitudeValue, longitude: longitudeValue }
        : {}),
      ...(locationLabelValue !== undefined ? { locationLabel: locationLabelValue } : {})
    }
  };
}

export interface FilterRangeInput {
  fromDate: string;
  toDate: string;
  minPrice: string;
  maxPrice: string;
}

export interface FilterRangeErrors {
  fromDate?: string;
  toDate?: string;
  dateRange?: string;
  minPrice?: string;
  maxPrice?: string;
  priceRange?: string;
}

export interface ValidatedFilterRange {
  errors: FilterRangeErrors;
  startsFrom?: string;
  startsBefore?: string;
  minPriceMinor?: number;
  maxPriceMinor?: number;
}

export function validateFilterRange(input: FilterRangeInput): ValidatedFilterRange {
  const errors: FilterRangeErrors = {};
  let startsFrom: string | undefined;
  let startsBefore: string | undefined;
  let minPriceMinor: number | undefined;
  let maxPriceMinor: number | undefined;

  const trimmedFrom = input.fromDate.trim();
  const trimmedTo = input.toDate.trim();

  if (trimmedFrom.length > 0) {
    const iso = startOfLocalDayIso(trimmedFrom);
    if (!iso) {
      errors.fromDate = 'Enter a valid start date.';
    } else {
      startsFrom = iso;
    }
  }

  if (trimmedTo.length > 0) {
    const iso = startOfNextLocalDayIso(trimmedTo);
    if (!iso) {
      errors.toDate = 'Enter a valid end date.';
    } else {
      startsBefore = iso;
    }
  }

  if (trimmedFrom.length > 0 && trimmedTo.length > 0 && !errors.fromDate && !errors.toDate) {
    if (trimmedFrom > trimmedTo) {
      errors.dateRange = 'End date must be on or after start date.';
    }
  }

  const trimmedMinPrice = input.minPrice.trim();
  const trimmedMaxPrice = input.maxPrice.trim();

  if (trimmedMinPrice.length > 0) {
    const minRes = parseInrToMinor(trimmedMinPrice);
    if (!minRes.ok) {
      errors.minPrice = minRes.error;
    } else {
      minPriceMinor = minRes.value;
    }
  }

  if (trimmedMaxPrice.length > 0) {
    const maxRes = parseInrToMinor(trimmedMaxPrice);
    if (!maxRes.ok) {
      errors.maxPrice = maxRes.error;
    } else {
      maxPriceMinor = maxRes.value;
    }
  }

  if (
    minPriceMinor !== undefined &&
    maxPriceMinor !== undefined &&
    minPriceMinor > maxPriceMinor
  ) {
    errors.priceRange = 'Maximum price must be greater than or equal to minimum price.';
  }

  return {
    errors,
    startsFrom,
    startsBefore,
    minPriceMinor,
    maxPriceMinor
  };
}

/**
 * Restricts post-login navigation to safe internal routes only.
 */
export function getSafeReturnPath(candidate: unknown): string {
  if (typeof candidate !== 'string') {
    return '/events';
  }

  const trimmed = candidate.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\r\n\t]/.test(trimmed)
  ) {
    return '/events';
  }

  const pathname = trimmed.split(/[?#]/, 1)[0] ?? '';
  if (pathname === '/' || pathname === '/login' || pathname === '/register') {
    return '/events';
  }

  return trimmed;
}
