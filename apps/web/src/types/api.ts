import type { EventCategory } from '../lib/validation.ts';

export type UserRole = 'user' | 'admin';

export interface User {
  id: string;
  email: string;
  role: UserRole;
}

export interface LoginResponse {
  accessToken: string;
  expiresIn: number;
  user: User;
}

export interface EventItem {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  ticketPriceMinor: number;
  capacity: number;
  seatsAvailable: number;
  latitude?: number;
  longitude?: number;
  locationLabel?: string;
  distanceKm?: number;
}

export interface GeoCoordinates {
  lat: number;
  lng: number;
}

export interface PublicEventsResponse {
  nextCursor?: string;
  events: EventItem[];
  userLocation: GeoCoordinates | null;
}

export interface BookingEventSummary {
  id: string;
  code: string;
  name: string;
  venue: string;
  startsAt: string;
}

export type BookingStatus = 'confirmed' | 'cancelled';

export interface BookingItem {
  refundStatus?: 'refund_required' | 'refunded';
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPriceMinor: number;
  totalPriceMinor: number;
  bookedAt: string;
  status: BookingStatus;
  cancelledAt: string | null;
  event: BookingEventSummary;
}

export interface AdminBookingItem extends BookingItem {
  customerEmail: string;
}

export interface AdminBookingsSummary {
  totalBookings: number;
  confirmedBookings: number;
  cancelledBookings: number;
  confirmedTickets: number;
  confirmedRevenueMinor: number;
}

export interface AdminBookingsResponse {
  bookings: AdminBookingItem[];
  summary: AdminBookingsSummary;
}

export interface EventSearchParams {
  name?: string;
  venue?: string;
  category?: string;
  startsFrom?: string;
  startsBefore?: string;
  minPriceMinor?: number;
  maxPriceMinor?: number;
}

export interface CreateEventPayload {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  ticketPriceMinor: number;
  capacity: number;
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
}

export interface UpdateEventPayload {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  ticketPriceMinor: number;
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
}

export interface BookEventResponse {
  booking: BookingItem;
  seatsAvailable: number;
}

export interface CancelBookingResponse {
  booking: BookingItem;
  seatsAvailable: number;
}

export interface RazorpayConfigResponse {
  reservationOnly?: boolean;
  enabled: boolean;
  keyId: string | null;
}

export interface RazorpayOrderResponse {
  keyId: string;
  orderId: string;
  amountMinor: number;
  currency: 'INR';
  event: EventItem;
  tickets: number;
  prefill: {
    email: string;
  };
}

export interface RazorpayVerifyPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface RazorpayPaymentSummary {
  orderId: string;
  paymentId: string;
  status: 'paid';
}

export interface RazorpayVerifyResponse {
  booking: BookingItem;
  seatsAvailable: number;
  payment: RazorpayPaymentSummary;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
  requestId?: string;
}
