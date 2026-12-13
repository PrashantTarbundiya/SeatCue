import { TicketQuantity } from '../../components/TicketQuantity.tsx';
import { ui } from '../../components/ui.ts';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../../api/client.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { FeedbackBanner } from '../../components/FeedbackBanner.tsx';
import { copyTextToClipboard } from '../../lib/clipboard.ts';
import { formatLocalDateTime, isEventUpcoming } from '../../lib/datetime.ts';
import { computeTotalMinor, formatInrFromMinor } from '../../lib/money.ts';
import {
  isReservationOnly,
  isRazorpayUnconfiguredError,
  runRazorpayCheckout,
  type RazorpayCheckoutStep
} from '../../lib/razorpay.ts';
import { validatePositiveWholeNumber } from '../../lib/validation.ts';
import type {
  BookEventResponse,
  BookingItem,
  EventItem,
  RazorpayConfigResponse,
  RazorpayPaymentSummary
} from '../../types/api.ts';

interface BookingDialogReceipt {
  booking: BookingItem;
  seatsAvailable: number;
  payment: RazorpayPaymentSummary | null;
}

type BookingPaymentStep = 'idle' | 'confirming_booking' | RazorpayCheckoutStep;

export interface BookingDialogProps {
  event: EventItem | null;
  nowMs: number;
  onClose: () => void;
  onBooked: (response: BookEventResponse) => void;
  onRefreshCatalogue: () => Promise<void> | void;
}

export function BookingDialog({
  event,
  nowMs,
  onClose,
  onBooked,
  onRefreshCatalogue
}: BookingDialogProps) {
  const { api, user, announce, setCachedBookings } = useAuth();
  const [rawQuantity, setRawQuantity] = useState('1');
  const [hasBadInput, setHasBadInput] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [dismissNotice, setDismissNotice] = useState<string | null>(null);
  const [closedByServer, setClosedByServer] = useState(false);
  const [unknownOutcome, setUnknownOutcome] = useState<string | null>(null);
  const [razorpayConfig, setRazorpayConfig] = useState<RazorpayConfigResponse | null>(null);
  const [paymentStep, setPaymentStep] = useState<BookingPaymentStep>('idle');
  const [receipt, setReceipt] = useState<BookingDialogReceipt | null>(null);
  const [copiedReference, setCopiedReference] = useState(false);

  const inFlightRef = useRef(false);
  const isMountedRef = useRef(true);
  const sessionSeqRef = useRef(0);
  const qtyInputRef = useRef<HTMLInputElement | null>(null);
  const doneButtonRef = useRef<HTMLButtonElement | null>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const qtyInputId = useId();
  const qtyErrId = useId();
  const lastEventIdRef = useRef<string | null>(null);
  const receiptRef = useRef<BookingDialogReceipt | null>(null);
  const prevReceiptRef = useRef<BookingDialogReceipt | null>(null);
  receiptRef.current = receipt;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimeoutRef.current !== null) {
        globalThis.clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const hadReceipt = prevReceiptRef.current !== null;
    prevReceiptRef.current = receipt;
    if (!hadReceipt && receipt !== null) {
      doneButtonRef.current?.focus();
    }
  }, [receipt]);

  useEffect(() => {
    const nextId = event?.id ?? null;
    if (nextId === null && receiptRef.current !== null) {
      return;
    }
    if (nextId !== lastEventIdRef.current) {
      lastEventIdRef.current = nextId;
      sessionSeqRef.current += 1;
      setRawQuantity('1');
      setHasBadInput(false);
      setFieldError(null);
      setConflictError(null);
      setDismissNotice(null);
      setClosedByServer(false);
      setUnknownOutcome(null);
      setRazorpayConfig(null);
      setPaymentStep('idle');
      setReceipt(null);
      setCopiedReference(false);
      inFlightRef.current = false;
    }
  }, [event?.id]);

  const eventIdForConfig = event?.id ?? null;
  const eventPriceForConfig = event?.ticketPriceMinor ?? 0;

  useEffect(() => {
    if (!eventIdForConfig || eventPriceForConfig <= 0) {
      setRazorpayConfig(null);
      return;
    }

    const controller = new AbortController();
    const seq = sessionSeqRef.current;

    api
      .getRazorpayConfig({ signal: controller.signal })
      .then((config) => {
        if (controller.signal.aborted || !isMountedRef.current || seq !== sessionSeqRef.current) {
          return;
        }
        setRazorpayConfig(config);
      })
      .catch(() => {
        if (controller.signal.aborted || !isMountedRef.current || seq !== sessionSeqRef.current) {
          return;
        }
        setRazorpayConfig({ enabled: false, keyId: null });
      });

    return () => {
      controller.abort();
    };
  }, [api, eventIdForConfig, eventPriceForConfig]);

  const handleClose = () => {
    sessionSeqRef.current += 1;
    lastEventIdRef.current = null;
    inFlightRef.current = false;
    setPaymentStep('idle');
    setRazorpayConfig(null);
    setDismissNotice(null);
    setReceipt(null);
    setCopiedReference(false);
    onClose();
  };

  const handleCopyReference = async (bookingId: string) => {
    const copied = await copyTextToClipboard(bookingId);
    if (copyTimeoutRef.current !== null) {
      globalThis.clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = null;
    }
    if (copied) {
      setCopiedReference(true);
      announce(`Copied booking reference ${bookingId}.`);
      copyTimeoutRef.current = globalThis.setTimeout(() => {
        setCopiedReference(false);
        copyTimeoutRef.current = null;
      }, 3000);
    } else {
      setCopiedReference(false);
      announce('Unable to copy booking reference in this browser.');
    }
  };

  const parsedQty = hasBadInput
    ? { ok: false as const, error: 'Ticket quantity must be a whole number.' }
    : validatePositiveWholeNumber(rawQuantity, 'Ticket quantity');

  const estimatedTotal =
    event && parsedQty.ok ? computeTotalMinor(event.ticketPriceMinor, parsedQty.value) : null;

  const hasStarted = event ? !isEventUpcoming(event.startsAt, nowMs) : false;
  const isSoldOut = event ? event.seatsAvailable <= 0 : false;
  const isPaidEvent = event ? event.ticketPriceMinor > 0 : false;
  const reservationOnly = isPaidEvent && isReservationOnly(razorpayConfig);
  const isGatewayDisabled = isPaidEvent && !reservationOnly && razorpayConfig?.enabled === false;
  const isSubmitting = paymentStep !== 'idle';
  const cannotSubmit =
    isSubmitting ||
    hasStarted ||
    isSoldOut ||
    closedByServer ||
    Boolean(unknownOutcome) ||
    (isPaidEvent && !razorpayConfig) ||
    isGatewayDisabled;

  const formattedTotal =
    estimatedTotal && estimatedTotal.ok ? formatInrFromMinor(estimatedTotal.value) : null;

  const submitLabel = (() => {
    if (reservationOnly) return isSubmitting ? 'Confirming…' : 'Confirm reservation';
    if (!isPaidEvent) {
      return paymentStep === 'confirming_booking' ? 'Confirming…' : 'Confirm booking';
    }
    if (paymentStep === 'creating_order') return 'Preparing Razorpay order…';
    if (paymentStep === 'checkout_open') return 'Waiting for Razorpay…';
    if (paymentStep === 'verifying') return 'Verifying payment…';
    return formattedTotal ? `Pay ${formattedTotal} with Razorpay` : 'Pay with Razorpay';
  })();

  const handleBookingApiError = (err: unknown) => {
    if (err instanceof ApiError && ['PAYMENT_REFUND_REQUIRED', 'PAYMENT_PENDING', 'PAYMENT_REFUNDED'].includes(err.code)) {
      setCachedBookings(null);
      setUnknownOutcome(err.message);
      announce(err.message);
      return;
    }
    if (isRazorpayUnconfiguredError(err)) {
      setRazorpayConfig({ enabled: false, keyId: null });
      setConflictError(null);
      announce('Online payments are unavailable right now.');
      return;
    }

    if (err instanceof UnknownOutcomeError || (err instanceof ApiError && err.status >= 500)) {
      setCachedBookings(null);
      const msg =
        'We could not confirm your booking. Check My Bookings before trying again to avoid buying twice.';
      setUnknownOutcome(msg);
      announce(msg);
      return;
    }

    if (err instanceof ApiError) {
      if (
        err.code === 'INSUFFICIENT_SEATS' ||
        err.code === 'EVENT_STARTED' ||
        err.code === 'EVENT_NOT_FOUND'
      ) {
        setConflictError(err.message);
        setClosedByServer(err.code !== 'INSUFFICIENT_SEATS');
        announce(err.message);
        void onRefreshCatalogue();
      } else if (err.code === 'VALIDATION_ERROR') {
        const msg = err.fieldErrors?.tickets ?? err.message;
        setFieldError(msg);
        announce(msg);
      } else {
        setConflictError(err.message);
        announce(err.message);
      }
      return;
    }

    if (err instanceof Error) {
      setConflictError(err.message);
      announce(err.message);
      return;
    }

    const fallbackMsg = 'Unable to initiate Razorpay Checkout. Please try again.';
    setConflictError(fallbackMsg);
    announce(fallbackMsg);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!event || inFlightRef.current || cannotSubmit) {
      return;
    }

    if (!parsedQty.ok) {
      setFieldError(parsedQty.error);
      return;
    }

    const totalCheck = computeTotalMinor(event.ticketPriceMinor, parsedQty.value);
    if (!totalCheck.ok) {
      setFieldError(totalCheck.error);
      return;
    }

    setFieldError(null);
    setConflictError(null);
    setDismissNotice(null);
    setUnknownOutcome(null);
    inFlightRef.current = true;

    const seq = sessionSeqRef.current;
    const isActive = () => isMountedRef.current && sessionSeqRef.current === seq;

    if (!isPaidEvent || reservationOnly) {
      setPaymentStep('confirming_booking');
      try {
        const response = await api.bookEvent(event.id, parsedQty.value);
        if (!isActive()) {
          return;
        }
        setCachedBookings(null);
        setReceipt({
          booking: response.booking,
          seatsAvailable: response.seatsAvailable,
          payment: null
        });
        onBooked(response);
        announce(
          `Booked ${response.booking.tickets} tickets for ${event.name}. Confirmed total ${formatInrFromMinor(response.booking.totalPriceMinor)}.`
        );
        void onRefreshCatalogue();
      } catch (err) {
        if (!isActive()) {
          return;
        }
        handleBookingApiError(err);
      } finally {
        inFlightRef.current = false;
        if (isActive()) {
          setPaymentStep('idle');
        }
      }
      return;
    }

    await runRazorpayCheckout({
      api,
      eventId: event.id,
      tickets: parsedQty.value,
      userEmail: user?.email,
      isActive,
      onStepChange: (step) => {
        if (step === 'idle') {
          inFlightRef.current = false;
        }
        setPaymentStep(step);
      },
      onAnnounce: announce,
      onSuccess: (verified) => {
        setCachedBookings(null);
        setReceipt({
          booking: verified.booking,
          seatsAvailable: verified.seatsAvailable,
          payment: verified.payment
        });
        onBooked({
          booking: verified.booking,
          seatsAvailable: verified.seatsAvailable
        });
        announce(
          `Payment verified and booked ${verified.booking.tickets} tickets for ${event.name}. Payment ID ${verified.payment.paymentId}.`
        );
        void onRefreshCatalogue();
      },
      onDismiss: () => {
        const msg = 'Payment window was closed before completion. No seats were reserved.';
        setDismissNotice(msg);
        announce(msg);
      },
      onPaymentFailed: (reason) => {
        setConflictError(reason);
        announce(reason);
      },
      onError: handleBookingApiError
    });
  };

  const receiptEvent = receipt?.booking.event ?? event;

  return (
    <Dialog
      open={Boolean(event || receipt)}
      onClose={handleClose}
      preventClose={isSubmitting}
      suspendFocusTrap={paymentStep === 'checkout_open'}
      initialFocusRef={qtyInputRef}
      title={receipt ? 'Booking confirmed' : event ? `Book ${event.name}` : 'Book tickets'}
      description={
        receiptEvent
          ? `Event ${receiptEvent.code} at ${receiptEvent.venue}, ${formatLocalDateTime(receiptEvent.startsAt)}`
          : undefined
      }
    >
      {receipt ? (
        <div className="space-y-4">
          <FeedbackBanner variant="success">
            <span>
              Reserved {receipt.booking.tickets}{' '}
              {receipt.booking.tickets === 1 ? 'ticket' : 'tickets'} for{' '}
              {receipt.booking.event.name}.
            </span>
          </FeedbackBanner>

          <dl className="rounded-control bg-accent-soft grid grid-cols-2 gap-3 px-4 py-3 text-sm">
            <div>
              <dt className="text-xs text-muted">Booking ID</dt>
              <dd className="mt-0.5 break-all font-outlier text-xs text-ink">
                {receipt.booking.id}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Booked at</dt>
              <dd className="mt-0.5 text-xs text-ink tabular-nums">
                {formatLocalDateTime(receipt.booking.bookedAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Unit price</dt>
              <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                {formatInrFromMinor(receipt.booking.unitPriceMinor)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Confirmed total</dt>
              <dd className="mt-0.5 font-display text-base font-bold text-ink tabular-nums">
                {formatInrFromMinor(receipt.booking.totalPriceMinor)}
              </dd>
            </div>
            {receipt.payment ? (
              <>
                <div>
                  <dt className="text-xs text-muted">Razorpay payment ID</dt>
                  <dd className="mt-0.5 break-all font-outlier text-xs text-ink tabular-nums">
                    {receipt.payment.paymentId}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Razorpay order ID</dt>
                  <dd className="mt-0.5 break-all font-outlier text-xs text-ink tabular-nums">
                    {receipt.payment.orderId}
                  </dd>
                </div>
              </>
            ) : null}
          </dl>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 max-sm:[&>*]:grow">
            <button
              type="button"
              onClick={() => void handleCopyReference(receipt.booking.id)}
              className={ui.secondary}
            >
              {copiedReference ? 'Copied reference' : 'Copy reference'}
            </button>
            <Link
              to="/bookings"
              onClick={handleClose}
              className={ui.secondary}
            >
              View My Bookings
            </Link>
            <button
              ref={doneButtonRef}
              type="button"
              onClick={handleClose}
              className={ui.primary}
            >
              Done
            </button>
          </div>
        </div>
      ) : event ? (
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <div>
              <p className="text-xs text-muted">Unit price</p>
              <p className="font-semibold text-ink tabular-nums">
                {formatInrFromMinor(event.ticketPriceMinor)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-muted">Remaining</p>
              <p className="font-semibold text-ink tabular-nums">
                {event.seatsAvailable} of {event.capacity} seats left
              </p>
            </div>
          </div>

          {isPaidEvent && razorpayConfig?.enabled && (
            <p className="text-sm text-muted">Complete checkout within 15 minutes. Seats are allocated after payment verification.</p>
          )}
          {reservationOnly ? (
            <p className="text-sm text-muted">Reservation only. No online payment will be taken.</p>
          ) : null}

          {isGatewayDisabled ? (
            <FeedbackBanner variant="warning">
              <span>
                Online payments are unavailable right now. Please try again later.
              </span>
            </FeedbackBanner>
          ) : null}

          {conflictError ? (
            <FeedbackBanner variant="error">
              <span>{conflictError}</span>
            </FeedbackBanner>
          ) : null}

          {dismissNotice ? (
            <FeedbackBanner variant="info">
              <span>{dismissNotice}</span>
            </FeedbackBanner>
          ) : null}

          {unknownOutcome ? (
            <FeedbackBanner variant="warning">
              <div className="space-y-2">
                <p>{unknownOutcome}</p>
                <Link to="/bookings" onClick={handleClose} className={`${ui.link} inline-flex`}>
                  Check My Bookings
                </Link>
              </div>
            </FeedbackBanner>
          ) : null}

          {hasStarted ? (
            <p role="alert" className="text-sm font-semibold text-error">
              Booking is closed because this event has started.
            </p>
          ) : isSoldOut ? (
            <p role="alert" className="text-sm font-semibold text-warning-soft-ink">
              This event is sold out with 0 seats remaining.
            </p>
          ) : null}

          <div>
            <label htmlFor={qtyInputId} className="block text-sm font-semibold text-ink">
              Ticket quantity
            </label>
            <TicketQuantity
              inputRef={qtyInputRef}
              id={qtyInputId}
              available={event.seatsAvailable}
              disabled={closedByServer || Boolean(unknownOutcome) || isSubmitting}
              value={rawQuantity}
              errorId={fieldError ? qtyErrId : undefined}
              onChange={(value, badInput) => {
                setRawQuantity(value);
                setHasBadInput(badInput);
                setFieldError(null);
                setConflictError(null);
                setDismissNotice(null);
              }}
            />
            {fieldError ? (
              <p id={qtyErrId} className="mt-1 min-h-[1lh] text-xs font-semibold text-error">
                {fieldError}
              </p>
            ) : estimatedTotal && !estimatedTotal.ok ? (
              <p id={qtyErrId} className="mt-1 min-h-[1lh] text-xs font-semibold text-error">
                {estimatedTotal.error}
              </p>
            ) : parsedQty.ok && event.seatsAvailable > 0 && parsedQty.value > event.seatsAvailable ? (
              <p className="mt-1 min-h-[1lh] text-xs font-semibold text-warning-soft-ink">
                Only {event.seatsAvailable}{' '}
                {event.seatsAvailable === 1 ? 'seat is' : 'seats are'} currently shown available.
              </p>
            ) : (
              <p className="mt-1 min-h-[1lh] text-xs text-muted" />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-ink px-4 py-4 text-accent-soft">
            <span className="text-sm text-paper">Estimated total</span>
            <span aria-live="polite" className="font-display text-xl font-bold tracking-tight tabular-nums">
              {estimatedTotal && estimatedTotal.ok
                ? formatInrFromMinor(estimatedTotal.value)
                : 'Not available'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 max-sm:[&>*]:grow">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleClose}
              className={ui.secondary}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={cannotSubmit}
              className={`${ui.primary} whitespace-normal! disabled:border-rule disabled:bg-paper-3 disabled:text-muted disabled:opacity-100!`}
            >
              {submitLabel}
            </button>
          </div>
        </form>
      ) : null}
    </Dialog>
  );
}
