import type {
  AdminBookingsResponse,
  ApiErrorDetail,
  BookEventResponse,
  BookingItem,
  BookingStatus,
  CancelBookingResponse,
  CreateEventPayload,
  EventItem,
  EventSearchParams,
  GeoCoordinates,
  LoginResponse,
  PublicEventsResponse,
  RazorpayConfigResponse,
  RazorpayOrderResponse,
  RazorpayVerifyPayload,
  RazorpayVerifyResponse,
  UpdateEventPayload,
  User
} from '../types/api.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors?: Record<string, string>;
  readonly requestId?: string;

  constructor(status: number, detail: ApiErrorDetail) {
    super(detail.message);
    this.name = 'ApiError';
    this.status = status;
    this.code = detail.code;
    this.fieldErrors = detail.fieldErrors;
    this.requestId = detail.requestId;
  }
}

export class UnknownOutcomeError extends Error {
  constructor(message = 'Unable to confirm the server response. Please check your status before retrying.') {
    super(message);
    this.name = 'UnknownOutcomeError';
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  getAccessToken?: () => string | null;
  onUnauthorized?: () => void;
  timeoutMs?: number;
}

export interface RequestOptions {
  signal?: AbortSignal;
}

export interface ApiClient {
  register(email: string, password: string): Promise<User>;
  login(email: string, password: string): Promise<LoginResponse>;
  getPublicEvents(location?: GeoCoordinates, options?: RequestOptions): Promise<PublicEventsResponse>;
  listEvents(options?: RequestOptions): Promise<EventItem[]>;
  searchEvents(params: EventSearchParams, options?: RequestOptions): Promise<EventItem[]>;
  createEvent(payload: CreateEventPayload): Promise<EventItem>;
  updateEvent(eventId: string, payload: UpdateEventPayload): Promise<EventItem>;
  deleteEvent(eventId: string): Promise<void>;
  addSeats(eventId: string, seats: number): Promise<EventItem>;
  bookEvent(eventId: string, tickets: number): Promise<BookEventResponse>;
  getMyBookings(options?: RequestOptions): Promise<BookingItem[]>;
  getAdminBookings(
    filters?: { eventId?: string; status?: BookingStatus },
    options?: RequestOptions
  ): Promise<AdminBookingsResponse>;
  cancelBooking(bookingId: string): Promise<CancelBookingResponse>;
  getRazorpayConfig(options?: RequestOptions): Promise<RazorpayConfigResponse>;
  createRazorpayOrder(eventId: string, tickets: number): Promise<RazorpayOrderResponse>;
  verifyRazorpayPayment(payload: RazorpayVerifyPayload): Promise<RazorpayVerifyResponse>;
}

const DEFAULT_TIMEOUT_MS = 15_000;

export function resolveBaseUrl(configured?: string): string {
  const envUrl = import.meta.env.VITE_API_URL as string | undefined;
  const raw = (configured ?? envUrl)?.trim() || 'http://localhost:4000/api';
  return raw.replace(/\/+$/, '');
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function parseErrorPayload(payload: unknown, status: number): ApiErrorDetail {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'error' in payload &&
    typeof (payload as { error?: unknown }).error === 'object' &&
    (payload as { error?: unknown }).error !== null
  ) {
    const errObj = (payload as { error: Record<string, unknown> }).error;
    const code = typeof errObj.code === 'string' ? errObj.code : `HTTP_${status}`;
    const message =
      typeof errObj.message === 'string' && errObj.message.trim().length > 0
        ? errObj.message
        : 'Request could not be completed.';
    const fieldErrors =
      typeof errObj.fieldErrors === 'object' && errObj.fieldErrors !== null
        ? (errObj.fieldErrors as Record<string, string>)
        : undefined;
    const requestId = typeof errObj.requestId === 'string' ? errObj.requestId : undefined;
    return { code, message, fieldErrors, requestId };
  }

  return {
    code: status >= 500 ? 'INTERNAL_ERROR' : `HTTP_${status}`,
    message:
      status >= 500
        ? 'The server could not confirm this request.'
        : 'The request could not be completed.'
  };
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const baseUrl = resolveBaseUrl(options.baseUrl);
  const fetchImpl = options.fetchFn ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function request<T>(
    path: string,
    init: {
      method?: string;
      body?: unknown;
      requiresAuth: boolean;
      signal?: AbortSignal;
    }
  ): Promise<T> {
    const headers = new Headers();
    if (init.body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }

    const token = init.requiresAuth ? options.getAccessToken?.() : null;
    if (init.requiresAuth) {
      if (!token) {
        options.onUnauthorized?.();
        throw new ApiError(401, {
          code: 'AUTH_REQUIRED',
          message: 'Sign in to continue.'
        });
      }
      headers.set('Authorization', `Bearer ${token}`);
    }

    const controller = new AbortController();
    let timedOut = false;

    const onCallerAbort = () => {
      controller.abort();
    };

    if (init.signal) {
      if (init.signal.aborted) {
        controller.abort();
      } else {
        init.signal.addEventListener('abort', onCallerAbort, { once: true });
      }
    }

    const timeoutId = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    let response: Response;
    let body: string;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method: init.method ?? 'GET',
        headers,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: controller.signal
      });
      // Fetch resolves at the headers. Keep cancellation active through the receipt.
      body = await response.text();
      if (controller.signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
    } catch (err) {
      if (init.signal?.aborted && !timedOut) {
        throw err instanceof Error ? err : new DOMException('Aborted', 'AbortError');
      }
      if (timedOut) {
        throw new UnknownOutcomeError('The request timed out before the server responded.');
      }
      if (isAbortError(err)) {
        throw err;
      }
      throw new UnknownOutcomeError('Unable to reach the SeatCue server. Check your connection.');
    } finally {
      globalThis.clearTimeout(timeoutId);
      init.signal?.removeEventListener('abort', onCallerAbort);
    }

    if (response.status === 204 && init.method === 'DELETE') {
      return undefined as T;
    }

    let parsedBody: unknown = null;
    try {
      parsedBody = JSON.parse(body);
    } catch {
      if (response.ok) {
        throw new UnknownOutcomeError('Received an unreadable response from the server.');
      }
    }

    if (!response.ok) {
      const detail = parseErrorPayload(parsedBody, response.status);
      if (init.requiresAuth && response.status === 401 && token === options.getAccessToken?.()) {
        options.onUnauthorized?.();
      }
      throw new ApiError(response.status, detail);
    }

    if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
      throw new UnknownOutcomeError('Received an incomplete response from the server.');
    }
    return parsedBody as T;
  }

  return {
    async register(email, password) {
      const data = await request<{ user: User }>('/auth/register', {
        method: 'POST',
        body: { email, password },
        requiresAuth: false
      });
      return data.user;
    },

    async login(email, password) {
      return request<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { email, password },
        requiresAuth: false
      });
    },

    async getPublicEvents(location, reqOptions) {
      const search = new URLSearchParams();
      if (location) {
        search.set('lat', String(location.lat));
        search.set('lng', String(location.lng));
      }
      const qs = search.toString();
      const path = qs ? `/public/events?${qs}` : '/public/events';
      return request<PublicEventsResponse>(path, {
        method: 'GET',
        requiresAuth: false,
        signal: reqOptions?.signal
      });
    },

    async listEvents(reqOptions) {
      const data = await request<{ events: EventItem[] }>('/events', {
        method: 'GET',
        requiresAuth: true,
        signal: reqOptions?.signal
      });
      return data.events;
    },

    async searchEvents(params, reqOptions) {
      const search = new URLSearchParams();
      if (params.name) search.set('name', params.name);
      if (params.venue) search.set('venue', params.venue);
      if (params.category) search.set('category', params.category);
      if (params.startsFrom) search.set('startsFrom', params.startsFrom);
      if (params.startsBefore) search.set('startsBefore', params.startsBefore);
      if (params.minPriceMinor !== undefined) {
        search.set('minPriceMinor', String(params.minPriceMinor));
      }
      if (params.maxPriceMinor !== undefined) {
        search.set('maxPriceMinor', String(params.maxPriceMinor));
      }

      const qs = search.toString();
      const path = qs ? `/events/search?${qs}` : '/events/search';
      const data = await request<{ events: EventItem[] }>(path, {
        method: 'GET',
        requiresAuth: true,
        signal: reqOptions?.signal
      });
      return data.events;
    },

    async createEvent(payload) {
      const data = await request<{ event: EventItem }>('/events', {
        method: 'POST',
        body: payload,
        requiresAuth: true
      });
      return data.event;
    },

    async updateEvent(eventId, payload) {
      const data = await request<{ event: EventItem }>(`/events/${encodeURIComponent(eventId)}`, {
        method: 'PUT',
        body: payload,
        requiresAuth: true
      });
      return data.event;
    },

    async deleteEvent(eventId) {
      await request<void>(`/events/${encodeURIComponent(eventId)}`, {
        method: 'DELETE',
        requiresAuth: true
      });
    },

    async addSeats(eventId, seats) {
      const data = await request<{ event: EventItem }>(
        `/events/${encodeURIComponent(eventId)}/add-seats`,
        {
          method: 'POST',
          body: { seats },
          requiresAuth: true
        }
      );
      return data.event;
    },

    async bookEvent(eventId, tickets) {
      const result = await request<BookEventResponse>(`/events/${encodeURIComponent(eventId)}/book`, {
        method: 'POST',
        body: { tickets },
        requiresAuth: true
      });
      const { booking } = result;
      if (
        !booking?.id || !booking.event || booking.status !== 'confirmed' ||
        booking.eventId !== eventId || booking.tickets !== tickets ||
        !Number.isSafeInteger(booking.totalPriceMinor) ||
        !Number.isSafeInteger(booking.unitPriceMinor) ||
        !Number.isSafeInteger(result.seatsAvailable)
      ) {
        throw new UnknownOutcomeError('The server returned an incomplete booking receipt.');
      }
      return result;
    },

    async getMyBookings(reqOptions) {
      const data = await request<{ bookings: BookingItem[] }>('/bookings/me', {
        method: 'GET',
        requiresAuth: true,
        signal: reqOptions?.signal
      });
      return data.bookings;
    },

    async getAdminBookings(filters, reqOptions) {
      const search = new URLSearchParams();
      if (filters?.eventId) search.set('eventId', filters.eventId);
      if (filters?.status) search.set('status', filters.status);
      const qs = search.toString();
      const path = qs ? `/admin/bookings?${qs}` : '/admin/bookings';
      return request<AdminBookingsResponse>(path, {
        method: 'GET',
        requiresAuth: true,
        signal: reqOptions?.signal
      });
    },

    async cancelBooking(bookingId) {
      return request<CancelBookingResponse>(
        `/bookings/${encodeURIComponent(bookingId)}/cancel`,
        {
          method: 'POST',
          requiresAuth: true
        }
      );
    },

    async getRazorpayConfig(reqOptions) {
      return request<RazorpayConfigResponse>('/payments/razorpay/config', {
        method: 'GET',
        requiresAuth: true,
        signal: reqOptions?.signal
      });
    },

    async createRazorpayOrder(eventId, tickets) {
      const result = await request<RazorpayOrderResponse>('/payments/razorpay/order', {
        method: 'POST',
        body: { eventId, tickets },
        requiresAuth: true
      });
      if (
        !result.keyId ||
        !result.orderId ||
        !result.event?.id ||
        !Number.isSafeInteger(result.amountMinor) ||
        !Number.isSafeInteger(result.tickets)
      ) {
        throw new UnknownOutcomeError('The server returned an incomplete Razorpay order.');
      }
      return result;
    },

    async verifyRazorpayPayment(payload) {
      const result = await request<RazorpayVerifyResponse>('/payments/razorpay/verify', {
        method: 'POST',
        body: payload,
        requiresAuth: true
      });
      const { booking, payment } = result;
      if (
        !booking?.id ||
        !booking.event ||
        booking.status !== 'confirmed' ||
        !Number.isSafeInteger(booking.totalPriceMinor) ||
        !Number.isSafeInteger(booking.unitPriceMinor) ||
        !Number.isSafeInteger(result.seatsAvailable) ||
        !payment?.orderId ||
        !payment?.paymentId ||
        payment.status !== 'paid'
      ) {
        throw new UnknownOutcomeError('The server returned an incomplete payment verification receipt.');
      }
      return result;
    }
  };
}
