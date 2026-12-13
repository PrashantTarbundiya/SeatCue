export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'AUTH_REQUIRED'
  | 'INVALID_TOKEN'
  | 'INVALID_CREDENTIALS'
  | 'ADMIN_REQUIRED'
  | 'EVENT_NOT_FOUND'
  | 'BOOKING_NOT_FOUND'
  | 'EMAIL_EXISTS'
  | 'EVENT_CODE_EXISTS'
  | 'INSUFFICIENT_SEATS'
  | 'EVENT_STARTED'
  | 'BOOKING_ALREADY_CANCELLED'
  | 'EVENT_HAS_BOOKINGS'
  | 'EVENT_START_LOCKED'
  | 'CAPACITY_LIMIT'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'PAYMENT_GATEWAY_NOT_CONFIGURED'
  | 'PAYMENT_GATEWAY_ERROR'
  | 'PAYMENT_REQUIRED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_REFUNDED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'EVENT_CHECKOUT_ACTIVE'
  | 'INVALID_PAYMENT_SIGNATURE'
  | 'PAYMENT_ORDER_NOT_FOUND'
  | 'PAYMENT_ORDER_CONFLICT'
  | 'PAYMENT_ORDER_FAILED'
  | 'PAYMENT_REFUND_REQUIRED'
  | 'INTERNAL_ERROR';

/**
 * Structured application error mapped directly to the JSON API error envelope.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode;
  readonly fieldErrors?: Record<string, string>;

  constructor(
    statusCode: number,
    code: ApiErrorCode,
    message: string,
    fieldErrors?: Record<string, string>
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export function validationError(
  message: string,
  fieldErrors?: Record<string, string>
): AppError {
  return new AppError(400, 'VALIDATION_ERROR', message, fieldErrors);
}
