import { validationError } from './errors.js';

export const EMAIL_MAX_LENGTH = 254;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const EVENT_CODE_MAX_LENGTH = 32;
export const EVENT_NAME_MAX_LENGTH = 120;
export const EVENT_VENUE_MAX_LENGTH = 160;
export const EVENT_LOCATION_LABEL_MAX_LENGTH = 160;
export const EVENT_CATEGORIES = [
  'concert',
  'conference',
  'sports',
  'theatre',
  'other'
] as const;
export const MAX_TICKET_PRICE_MINOR = 1_000_000_000;
export const PG_INT_MAX = 2_147_483_647;

export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export interface RegisterInput {
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface GeoCoordinates {
  lat: number;
  lng: number;
}

export interface CreateEventInput {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: Date;
  ticketPriceMinor: number;
  capacity: number;
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
}

export interface UpdateEventInput {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: Date;
  ticketPriceMinor: number;
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
}

export interface PublicEventsQuery {
  userLocation: GeoCoordinates | null;
}

export interface BookEventInput {
  tickets: number;
}

export interface AddSeatsInput {
  seats: number;
}

export interface CreateRazorpayOrderInput {
  eventId: string;
  tickets: number;
}

export interface VerifyRazorpayPaymentInput {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface EventSearchFilters {
  name?: string;
  venue?: string;
  category?: string;
  startsFrom?: Date;
  startsBefore?: Date;
  minPriceMinor?: number;
  maxPriceMinor?: number;
}

export type AdminBookingStatusFilter = 'confirmed' | 'cancelled';

export interface AdminBookingsQuery {
  eventId?: string;
  status?: AdminBookingStatusFilter;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@(?:[^\s@.]+\.)+[^\s@.]+$/;
const OFFSET_ISO_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?([Zz]|([+-])(\d{2}):(\d{2}))$/;
const CATEGORY_SET = new Set<string>(EVENT_CATEGORIES);
const DECIMAL_NUMBER_REGEX = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export function validateUuidParam(value: unknown, fieldName = 'id'): string {
  if (!isUuid(value)) {
    throw validationError(`Invalid ${fieldName} UUID.`, {
      [fieldName]: 'Must be a valid UUID.'
    });
  }
  return value.toLowerCase();
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeEventCode(value: string): string {
  return value.trim().toUpperCase();
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * Parses an offset-aware ISO 8601 timestamp (`Z` or `+-HH:MM`) while rejecting
 * naive date-times and calendar-invalid dates that JS Date would otherwise roll over.
 */
export function parseOffsetIsoDateTime(value: unknown): Date | null {
  if (typeof value !== 'string') {
    return null;
  }

  const match = OFFSET_ISO_REGEX.exec(value);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fraction = match[7] ?? '';
  const tzToken = match[8]!;

  if (year < 1 || month < 1 || month > 12) {
    return null;
  }
  if (day < 1 || day > daysInMonth(year, month)) {
    return null;
  }
  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  let offsetMinutes = 0;
  if (tzToken.toUpperCase() !== 'Z') {
    const sign = match[9] === '-' ? -1 : 1;
    const offsetHours = Number(match[10]);
    const offsetMins = Number(match[11]);
    if (offsetHours > 23 || offsetMins > 59) {
      return null;
    }
    offsetMinutes = sign * (offsetHours * 60 + offsetMins);
  }

  const milliseconds = fraction ? Number(fraction.padEnd(3, '0').slice(0, 3)) : 0;
  const utcDate = new Date(Date.UTC(year, month - 1, day, hour, minute, second, milliseconds));
  if (year < 100) {
    // Date.UTC maps years 0..99 into 1900..1999; set the exact four-digit year explicitly.
    utcDate.setUTCFullYear(year);
  }
  const epochMs = utcDate.getTime() - offsetMinutes * 60_000;

  if (!Number.isFinite(epochMs)) {
    return null;
  }

  const parsed = new Date(epochMs);
  if (parsed.getUTCFullYear() < 1) {
    return null;
  }

  return parsed;
}

/**
 * An event is upcoming only when the sampled instant is strictly before its start time.
 */
export function isEventUpcoming(startsAt: Date, sampledNow: Date): boolean {
  return sampledNow.getTime() < startsAt.getTime();
}

/**
 * Computes `unitPriceMinor * tickets` with BigInt and rejects results beyond
 * JavaScript's safe integer range before serializing to JSON.
 */
export function calculateBookingTotalMinor(unitPriceMinor: number, tickets: number): number {
  if (!Number.isSafeInteger(unitPriceMinor) || unitPriceMinor < 0) {
    throw validationError('Invalid unit price.', {
      ticketPriceMinor: 'Must be a non-negative safe integer.'
    });
  }
  if (!Number.isSafeInteger(tickets) || tickets < 1) {
    throw validationError('Invalid ticket quantity.', {
      tickets: 'Must be a positive safe integer.'
    });
  }

  const total = BigInt(unitPriceMinor) * BigInt(tickets);
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw validationError('Computed booking total exceeds the supported integer range.', {
      tickets: 'Total price exceeds the supported integer range.'
    });
  }

  return Number(total);
}

function assertStrictObject(
  body: unknown,
  allowedKeys: readonly string[]
): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw validationError('Request body must be a JSON object.');
  }

  const record = body as Record<string, unknown>;
  const allowed = new Set(allowedKeys);
  const fieldErrors: Record<string, string> = {};

  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      fieldErrors[key] = `Unknown field "${key}" is not allowed.`;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw validationError('Request body contains unsupported fields.', fieldErrors);
  }

  return record;
}

function throwIfFieldErrors(fieldErrors: Record<string, string>, summary: string): void {
  if (Object.keys(fieldErrors).length > 0) {
    throw validationError(summary, fieldErrors);
  }
}

function parseBoundedString(
  raw: unknown,
  field: string,
  maxLength: number,
  fieldErrors: Record<string, string>,
  transform: (value: string) => string = (value) => value.trim()
): string | undefined {
  if (typeof raw !== 'string') {
    fieldErrors[field] = `${field} must be a string.`;
    return undefined;
  }
  const normalized = transform(raw);
  if (normalized.length < 1 || normalized.length > maxLength) {
    fieldErrors[field] = `${field} must be between 1 and ${maxLength} characters.`;
    return undefined;
  }
  return normalized;
}

function parseStrictInt(
  raw: unknown,
  field: string,
  min: number,
  max: number,
  fieldErrors: Record<string, string>
): number | undefined {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw)) {
    fieldErrors[field] = `${field} must be a safe integer.`;
    return undefined;
  }
  if (raw < min || raw > max) {
    fieldErrors[field] = `${field} must be between ${min} and ${max}.`;
    return undefined;
  }
  return raw;
}

function validateEmailField(
  raw: unknown,
  fieldErrors: Record<string, string>
): string | undefined {
  const normalized = parseBoundedString(
    raw,
    'email',
    EMAIL_MAX_LENGTH,
    fieldErrors,
    normalizeEmail
  );
  if (normalized !== undefined && !EMAIL_REGEX.test(normalized)) {
    fieldErrors.email = 'email must be a valid email address.';
    return undefined;
  }
  return normalized;
}

export function validateRegisterInput(body: unknown): RegisterInput {
  const record = assertStrictObject(body, ['email', 'password']);
  const fieldErrors: Record<string, string> = {};

  const email = validateEmailField(record.email, fieldErrors);

  let password: string | undefined;
  if (typeof record.password !== 'string') {
    fieldErrors.password = 'password must be a string.';
  } else if (
    record.password.trim().length === 0 ||
    record.password.length < PASSWORD_MIN_LENGTH ||
    record.password.length > PASSWORD_MAX_LENGTH
  ) {
    fieldErrors.password = `password must be non-blank and between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters.`;
  } else {
    password = record.password;
  }

  throwIfFieldErrors(fieldErrors, 'Invalid registration input.');
  return { email: email!, password: password! };
}

export function validateLoginInput(body: unknown): LoginInput {
  const record = assertStrictObject(body, ['email', 'password']);
  const fieldErrors: Record<string, string> = {};

  const email = validateEmailField(record.email, fieldErrors);

  let password: string | undefined;
  if (typeof record.password !== 'string') {
    fieldErrors.password = 'password must be a string.';
  } else if (
    record.password.trim().length === 0 ||
    record.password.length > PASSWORD_MAX_LENGTH
  ) {
    fieldErrors.password = `password must be non-blank and at most ${PASSWORD_MAX_LENGTH} characters.`;
  } else {
    password = record.password;
  }

  throwIfFieldErrors(fieldErrors, 'Invalid login input.');
  return { email: email!, password: password! };
}

function validateCommonEventFields(
  record: Record<string, unknown>,
  fieldErrors: Record<string, string>
): {
  code?: string;
  name?: string;
  venue?: string;
  category?: EventCategory;
  startsAt?: Date;
  ticketPriceMinor?: number;
} {
  const code = parseBoundedString(
    record.code,
    'code',
    EVENT_CODE_MAX_LENGTH,
    fieldErrors,
    normalizeEventCode
  );
  const name = parseBoundedString(record.name, 'name', EVENT_NAME_MAX_LENGTH, fieldErrors);
  const venue = parseBoundedString(record.venue, 'venue', EVENT_VENUE_MAX_LENGTH, fieldErrors);

  let category: EventCategory | undefined;
  if (typeof record.category !== 'string' || !CATEGORY_SET.has(record.category)) {
    fieldErrors.category = `category must be one of: ${EVENT_CATEGORIES.join(', ')}.`;
  } else {
    category = record.category as EventCategory;
  }

  let startsAt: Date | undefined;
  const parsedDate = parseOffsetIsoDateTime(record.startsAt);
  if (!parsedDate) {
    fieldErrors.startsAt = 'startsAt must be a valid offset-aware ISO 8601 timestamp.';
  } else {
    startsAt = parsedDate;
  }

  const ticketPriceMinor = parseStrictInt(
    record.ticketPriceMinor,
    'ticketPriceMinor',
    0,
    MAX_TICKET_PRICE_MINOR,
    fieldErrors
  );

  return { code, name, venue, category, startsAt, ticketPriceMinor };
}

function parseFiniteCoordinate(
  raw: unknown,
  field: string,
  min: number,
  max: number,
  fieldErrors: Record<string, string>
): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    fieldErrors[field] = `${field} must be a finite number.`;
    return undefined;
  }
  if (raw < min || raw > max) {
    fieldErrors[field] = `${field} must be between ${min} and ${max}.`;
    return undefined;
  }
  return raw === 0 ? 0 : raw;
}

function validateOptionalEventLocation(
  record: Record<string, unknown>,
  fieldErrors: Record<string, string>
): {
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
} {
  const rawLat = record.latitude;
  const rawLng = record.longitude;
  let latitude: number | null | undefined;
  let longitude: number | null | undefined;

  if (rawLat === undefined && rawLng === undefined) {
    latitude = undefined;
    longitude = undefined;
  } else if (rawLat === null && rawLng === null) {
    latitude = null;
    longitude = null;
  } else {
    if (rawLat !== undefined && rawLat !== null) {
      latitude = parseFiniteCoordinate(rawLat, 'latitude', -90, 90, fieldErrors);
    }
    if (rawLng !== undefined && rawLng !== null) {
      longitude = parseFiniteCoordinate(rawLng, 'longitude', -180, 180, fieldErrors);
    }
    if (rawLat === undefined || rawLat === null) {
      fieldErrors.latitude =
        rawLng === null
          ? 'latitude and longitude must both be null to clear coordinates.'
          : 'latitude and longitude must both be provided together.';
    }
    if (rawLng === undefined || rawLng === null) {
      fieldErrors.longitude =
        rawLat === null
          ? 'latitude and longitude must both be null to clear coordinates.'
          : 'latitude and longitude must both be provided together.';
    }
  }

  let locationLabel: string | null | undefined;
  if (record.locationLabel === undefined) {
    locationLabel = undefined;
  } else if (record.locationLabel === null) {
    locationLabel = null;
  } else {
    locationLabel = parseBoundedString(
      record.locationLabel,
      'locationLabel',
      EVENT_LOCATION_LABEL_MAX_LENGTH,
      fieldErrors
    );
  }

  return {
    ...(latitude !== undefined ? { latitude } : {}),
    ...(longitude !== undefined ? { longitude } : {}),
    ...(locationLabel !== undefined ? { locationLabel } : {})
  };
}

export function validateCreateEventInput(body: unknown): CreateEventInput {
  const record = assertStrictObject(body, [
    'code',
    'name',
    'venue',
    'category',
    'startsAt',
    'ticketPriceMinor',
    'capacity',
    'latitude',
    'longitude',
    'locationLabel'
  ]);
  const fieldErrors: Record<string, string> = {};
  const common = validateCommonEventFields(record, fieldErrors);
  const capacity = parseStrictInt(record.capacity, 'capacity', 0, PG_INT_MAX, fieldErrors);
  const location = validateOptionalEventLocation(record, fieldErrors);

  throwIfFieldErrors(fieldErrors, 'Invalid event creation input.');
  return {
    code: common.code!,
    name: common.name!,
    venue: common.venue!,
    category: common.category!,
    startsAt: common.startsAt!,
    ticketPriceMinor: common.ticketPriceMinor!,
    capacity: capacity!,
    ...location
  };
}

export function validateUpdateEventInput(body: unknown): UpdateEventInput {
  const record = assertStrictObject(body, [
    'code',
    'name',
    'venue',
    'category',
    'startsAt',
    'ticketPriceMinor',
    'latitude',
    'longitude',
    'locationLabel'
  ]);
  const fieldErrors: Record<string, string> = {};
  const common = validateCommonEventFields(record, fieldErrors);
  const location = validateOptionalEventLocation(record, fieldErrors);

  throwIfFieldErrors(fieldErrors, 'Invalid event update input.');
  return {
    code: common.code!,
    name: common.name!,
    venue: common.venue!,
    category: common.category!,
    startsAt: common.startsAt!,
    ticketPriceMinor: common.ticketPriceMinor!,
    ...location
  };
}

export function validateBookEventInput(body: unknown): BookEventInput {
  const record = assertStrictObject(body, ['tickets']);
  const fieldErrors: Record<string, string> = {};
  const tickets = parseStrictInt(record.tickets, 'tickets', 1, PG_INT_MAX, fieldErrors);

  throwIfFieldErrors(fieldErrors, 'Invalid booking request.');
  return { tickets: tickets! };
}

export function validateAddSeatsInput(body: unknown): AddSeatsInput {
  const record = assertStrictObject(body, ['seats']);
  const fieldErrors: Record<string, string> = {};
  const seats = parseStrictInt(record.seats, 'seats', 1, PG_INT_MAX, fieldErrors);

  throwIfFieldErrors(fieldErrors, 'Invalid add-seats request.');
  return { seats: seats! };
}

export function validateCreateRazorpayOrderInput(body: unknown): CreateRazorpayOrderInput {
  const record = assertStrictObject(body, ['eventId', 'tickets']);
  const fieldErrors: Record<string, string> = {};

  let eventId: string | undefined;
  if (!isUuid(record.eventId)) {
    fieldErrors.eventId = 'eventId must be a valid UUID.';
  } else {
    eventId = record.eventId.toLowerCase();
  }

  const tickets = parseStrictInt(record.tickets, 'tickets', 1, PG_INT_MAX, fieldErrors);

  throwIfFieldErrors(fieldErrors, 'Invalid payment order request.');
  return { eventId: eventId!, tickets: tickets! };
}

export function validateVerifyRazorpayPaymentInput(body: unknown): VerifyRazorpayPaymentInput {
  const record = assertStrictObject(body, [
    'razorpay_order_id',
    'razorpay_payment_id',
    'razorpay_signature'
  ]);
  const fieldErrors: Record<string, string> = {};

  const orderId = parseBoundedString(
    record.razorpay_order_id,
    'razorpay_order_id',
    128,
    fieldErrors
  );
  const paymentId = parseBoundedString(
    record.razorpay_payment_id,
    'razorpay_payment_id',
    128,
    fieldErrors
  );
  const signature = parseBoundedString(
    record.razorpay_signature,
    'razorpay_signature',
    256,
    fieldErrors
  );

  throwIfFieldErrors(fieldErrors, 'Invalid payment verification request.');
  return {
    razorpay_order_id: orderId!,
    razorpay_payment_id: paymentId!,
    razorpay_signature: signature!
  };
}

function readOptionalQueryString(
  raw: unknown,
  field: string,
  fieldErrors: Record<string, string>
): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    fieldErrors[field] = `${field} must be a single string query parameter.`;
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseQueryPrice(
  raw: string | undefined,
  field: string,
  fieldErrors: Record<string, string>
): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!/^\d+$/.test(raw)) {
    fieldErrors[field] = `${field} must be a non-negative integer.`;
    return undefined;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    fieldErrors[field] = `${field} must be a valid safe non-negative integer.`;
    return undefined;
  }
  return parsed;
}

function parseQueryCoordinate(
  raw: string | undefined,
  field: string,
  min: number,
  max: number,
  fieldErrors: Record<string, string>
): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!DECIMAL_NUMBER_REGEX.test(raw)) {
    fieldErrors[field] = `${field} must be a finite number.`;
    return undefined;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    fieldErrors[field] = `${field} must be a finite number.`;
    return undefined;
  }
  if (parsed < min || parsed > max) {
    fieldErrors[field] = `${field} must be between ${min} and ${max}.`;
    return undefined;
  }
  return parsed === 0 ? 0 : parsed;
}

export function validatePublicEventsQuery(
  query: Record<string, unknown>
): PublicEventsQuery {
  const fieldErrors: Record<string, string> = {};
  const latRaw = readOptionalQueryString(query.lat, 'lat', fieldErrors);
  const lngRaw = readOptionalQueryString(query.lng, 'lng', fieldErrors);

  const hasLatInput = latRaw !== undefined || 'lat' in fieldErrors;
  const hasLngInput = lngRaw !== undefined || 'lng' in fieldErrors;

  if (!hasLatInput && !hasLngInput) {
    return { userLocation: null };
  }

  const lat = parseQueryCoordinate(latRaw, 'lat', -90, 90, fieldErrors);
  const lng = parseQueryCoordinate(lngRaw, 'lng', -180, 180, fieldErrors);

  if (hasLatInput && !hasLngInput) {
    fieldErrors.lng = 'lat and lng must both be provided together.';
  }
  if (hasLngInput && !hasLatInput) {
    fieldErrors.lat = 'lat and lng must both be provided together.';
  }

  throwIfFieldErrors(fieldErrors, 'Invalid public events query parameters.');
  return {
    userLocation: {
      lat: lat!,
      lng: lng!
    }
  };
}

export function validateEventSearchQuery(query: Record<string, unknown>): EventSearchFilters {
  const fieldErrors: Record<string, string> = {};

  const name = readOptionalQueryString(query.name, 'name', fieldErrors);
  const venue = readOptionalQueryString(query.venue, 'venue', fieldErrors);
  const categoryRaw = readOptionalQueryString(query.category, 'category', fieldErrors);
  const startsFromRaw = readOptionalQueryString(query.startsFrom, 'startsFrom', fieldErrors);
  const startsBeforeRaw = readOptionalQueryString(query.startsBefore, 'startsBefore', fieldErrors);
  const minPriceRaw = readOptionalQueryString(query.minPriceMinor, 'minPriceMinor', fieldErrors);
  const maxPriceRaw = readOptionalQueryString(query.maxPriceMinor, 'maxPriceMinor', fieldErrors);

  let startsFrom: Date | undefined;
  if (startsFromRaw !== undefined) {
    const parsed = parseOffsetIsoDateTime(startsFromRaw);
    if (!parsed) {
      fieldErrors.startsFrom = 'startsFrom must be a valid offset-aware ISO 8601 timestamp.';
    } else {
      startsFrom = parsed;
    }
  }

  let startsBefore: Date | undefined;
  if (startsBeforeRaw !== undefined) {
    const parsed = parseOffsetIsoDateTime(startsBeforeRaw);
    if (!parsed) {
      fieldErrors.startsBefore = 'startsBefore must be a valid offset-aware ISO 8601 timestamp.';
    } else {
      startsBefore = parsed;
    }
  }

  if (startsFrom && startsBefore && startsFrom.getTime() >= startsBefore.getTime()) {
    fieldErrors.startsBefore = 'startsBefore must be strictly after startsFrom.';
  }

  const minPriceMinor = parseQueryPrice(minPriceRaw, 'minPriceMinor', fieldErrors);
  const maxPriceMinor = parseQueryPrice(maxPriceRaw, 'maxPriceMinor', fieldErrors);

  if (
    minPriceMinor !== undefined &&
    maxPriceMinor !== undefined &&
    minPriceMinor > maxPriceMinor
  ) {
    fieldErrors.maxPriceMinor = 'maxPriceMinor must be greater than or equal to minPriceMinor.';
  }

  throwIfFieldErrors(fieldErrors, 'Invalid search query parameters.');

  return {
    name,
    venue,
    category: categoryRaw ? categoryRaw.toLowerCase() : undefined,
    startsFrom,
    startsBefore,
    minPriceMinor,
    maxPriceMinor
  };
}

export function validateAdminBookingsQuery(
  query: Record<string, unknown>
): AdminBookingsQuery {
  const fieldErrors: Record<string, string> = {};

  const eventIdRaw = readOptionalQueryString(query.eventId, 'eventId', fieldErrors);
  const statusRaw = readOptionalQueryString(query.status, 'status', fieldErrors);

  let eventId: string | undefined;
  if (eventIdRaw !== undefined) {
    if (!isUuid(eventIdRaw)) {
      fieldErrors.eventId = 'eventId must be a valid UUID.';
    } else {
      eventId = eventIdRaw.toLowerCase();
    }
  }

  let status: AdminBookingStatusFilter | undefined;
  if (statusRaw !== undefined) {
    if (statusRaw !== 'confirmed' && statusRaw !== 'cancelled') {
      fieldErrors.status = 'status must be either "confirmed" or "cancelled".';
    } else {
      status = statusRaw;
    }
  }

  throwIfFieldErrors(fieldErrors, 'Invalid admin bookings query parameters.');

  return {
    ...(eventId !== undefined ? { eventId } : {}),
    ...(status !== undefined ? { status } : {})
  };
}
