import { TicketQuantity } from '../components/TicketQuantity.tsx';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import { CalendarIcon, MapPinIcon, ShieldIcon } from '../components/Icons.tsx';
import { TicketDate } from '../components/TicketDate.tsx';
import { ui } from '../components/ui.ts';
import { PageHeading } from '../components/PageHeading.tsx';
import { useNow } from '../hooks/useNow.ts';
import { copyTextToClipboard } from '../lib/clipboard.ts';
import { formatLocalDateTime, isEventUpcoming } from '../lib/datetime.ts';
import { computeTotalMinor, formatInrFromMinor } from '../lib/money.ts';
import {
  isReservationOnly,
  isRazorpayUnconfiguredError,
  runRazorpayCheckout,
  type RazorpayCheckoutStep
} from '../lib/razorpay.ts';
import { validatePositiveWholeNumber } from '../lib/validation.ts';
import type {
  BookingItem,
  EventItem,
  RazorpayConfigResponse,
  RazorpayPaymentSummary
} from '../types/api.ts';

interface PaymentReceipt {
  booking: BookingItem;
  seatsAvailable: number;
  payment: RazorpayPaymentSummary | null;
}

type PaymentStep = 'idle' | 'confirming_booking' | RazorpayCheckoutStep;

export function PaymentPage() {
  const {
    api,
    user,
    cachedEvents,
    setCachedEvents,
    cachedBookings,
    setCachedBookings,
    announce
  } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedEventId = searchParams.get('eventId') ?? '';
  const requestedTicketsParam = searchParams.get('tickets') ?? '';

  const [events, setEvents] = useState<EventItem[] | null>(cachedEvents);
  const [razorpayConfig, setRazorpayConfig] = useState<RazorpayConfigResponse | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string>(requestedEventId);
  const [rawQuantity, setRawQuantity] = useState<string>(() => {
    if (!requestedTicketsParam) return '1';
    const parsed = validatePositiveWholeNumber(requestedTicketsParam, 'Ticket quantity');
    return parsed.ok ? String(parsed.value) : '1';
  });
  const [hasBadInput, setHasBadInput] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [missingEventNotice, setMissingEventNotice] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const [paymentStep, setPaymentStep] = useState<PaymentStep>('idle');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [dismissNotice, setDismissNotice] = useState<string | null>(null);
  const [unknownOutcome, setUnknownOutcome] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);
  const [copiedReference, setCopiedReference] = useState(false);

  const eventSelectId = useId();
  const checkoutFormId = useId();
  const qtyInputId = useId();
  const qtyErrorId = useId();
  const inFlightRef = useRef(false);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimeoutRef.current !== null) {
        globalThis.clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const deadlines = useMemo(
    () => (events ?? []).map((evt) => evt.startsAt),
    [events]
  );
  const nowMs = useNow(deadlines);

  const loadPaymentContext = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    setIsLoading(true);
    setLoadError(null);

    try {
      const [nextEvents, nextConfig] = await Promise.all([
        api.listEvents({ signal: controller.signal }),
        api.getRazorpayConfig({ signal: controller.signal }).catch((err: unknown) => {
          if (isRazorpayUnconfiguredError(err)) {
            return { enabled: false, keyId: null } satisfies RazorpayConfigResponse;
          }
          throw err;
        })
      ]);

      if (controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }

      setEvents(nextEvents);
      setCachedEvents(nextEvents);
      setRazorpayConfig(nextConfig);
    } catch (err) {
      if (
        controller.signal.aborted ||
        seq !== requestSeqRef.current ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }

      if (err instanceof ApiError || err instanceof UnknownOutcomeError) {
        setLoadError(err.message);
      } else {
        setLoadError('Unable to load checkout details. Please try again.');
      }
    } finally {
      if (seq === requestSeqRef.current && !controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [api, setCachedEvents]);

  useEffect(() => {
    void loadPaymentContext();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadPaymentContext, refreshNonce]);

  const upcomingAvailableEvents = useMemo(
    () =>
      (events ?? []).filter(
        (evt) => isEventUpcoming(evt.startsAt, nowMs) && evt.seatsAvailable > 0
      ),
    [events, nowMs]
  );

  useEffect(() => {
    if (!events) return;

    if (selectedEventId && events.some((evt) => evt.id === selectedEventId)) {
      if (requestedEventId === selectedEventId) setMissingEventNotice(null);
      return;
    }

    if (requestedEventId && !events.some((evt) => evt.id === requestedEventId)) {
      setMissingEventNotice(
        'The requested event is no longer in the programme. Choose another available event below.'
      );
    } else {
      setMissingEventNotice(null);
    }

    if (upcomingAvailableEvents.length > 0) {
      setSelectedEventId(upcomingAvailableEvents[0]!.id);
    } else {
      setSelectedEventId('');
    }
  }, [events, requestedEventId, selectedEventId, upcomingAvailableEvents]);

  const selectedEvent = useMemo(() => {
    if (!events || !selectedEventId) return null;
    return events.find((evt) => evt.id === selectedEventId) ?? null;
  }, [events, selectedEventId]);

  const selectableEvents = useMemo(() => {
    if (!selectedEvent) return upcomingAvailableEvents;
    if (upcomingAvailableEvents.some((evt) => evt.id === selectedEvent.id)) {
      return upcomingAvailableEvents;
    }
    return [selectedEvent, ...upcomingAvailableEvents];
  }, [selectedEvent, upcomingAvailableEvents]);

  const parsedQty = hasBadInput
    ? { ok: false as const, error: 'Ticket quantity must be a whole number.' }
    : validatePositiveWholeNumber(rawQuantity, 'Ticket quantity');

  const estimatedTotal =
    selectedEvent && parsedQty.ok
      ? computeTotalMinor(selectedEvent.ticketPriceMinor, parsedQty.value)
      : null;

  const hasStarted = selectedEvent ? !isEventUpcoming(selectedEvent.startsAt, nowMs) : false;
  const isSoldOut = selectedEvent ? selectedEvent.seatsAvailable <= 0 : false;
  const isFreeEvent = selectedEvent ? selectedEvent.ticketPriceMinor === 0 : false;
  const reservationOnly = !isFreeEvent && isReservationOnly(razorpayConfig);
  const isGatewayDisabled = !isFreeEvent && !reservationOnly && (!razorpayConfig || !razorpayConfig.enabled);
  const isBusy = paymentStep !== 'idle';

  const canPay =
    Boolean(selectedEvent) &&
    !hasStarted &&
    !isSoldOut &&
    !isBusy &&
    !unknownOutcome &&
    (isFreeEvent || !isGatewayDisabled);

  const updateCachesAfterBooking = useCallback(
    (booking: BookingItem, seatsAvailable: number) => {
      setEvents((prev) =>
        prev
          ? prev.map((item) =>
              item.id === booking.eventId ? { ...item, seatsAvailable } : item
            )
          : prev
      );
      if (cachedEvents) {
        setCachedEvents(
          cachedEvents.map((item) =>
            item.id === booking.eventId ? { ...item, seatsAvailable } : item
          )
        );
      }
      if (cachedBookings) {
        setCachedBookings([
          booking,
          ...cachedBookings.filter((item) => item.id !== booking.id)
        ]);
      } else {
        setCachedBookings(null);
      }
    },
    [cachedBookings, cachedEvents, setCachedBookings, setCachedEvents]
  );

  const handleBookingApiError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && ['PAYMENT_REFUND_REQUIRED', 'PAYMENT_PENDING', 'PAYMENT_REFUNDED'].includes(err.code)) {
        setCachedBookings(null);
        setUnknownOutcome(err.message);
        announce(err.message);
        return;
      }
      if (isRazorpayUnconfiguredError(err)) {
        setRazorpayConfig({ enabled: false, keyId: null });
        const msg =
          'Online payments are unavailable right now. Please try again later.';
        setPaymentError(null);
        announce(msg);
        return;
      }

      if (err instanceof UnknownOutcomeError || !(err instanceof ApiError) || err.status >= 500) {
        setCachedBookings(null);
        const msg =
          'We could not confirm your payment or reservation. Check My Bookings before retrying to avoid buying twice.';
        setUnknownOutcome(msg);
        announce(msg);
        return;
      }

      if (
        err.code === 'INSUFFICIENT_SEATS' ||
        err.code === 'EVENT_STARTED' ||
        err.code === 'EVENT_NOT_FOUND'
      ) {
        setPaymentError(err.message);
        announce(err.message);
        setRefreshNonce((n) => n + 1);
        return;
      }

      if (err.code === 'VALIDATION_ERROR') {
        const msg = err.fieldErrors?.tickets ?? err.message;
        setFieldError(msg);
        announce(msg);
        return;
      }

      setPaymentError(err.message);
      announce(err.message);
    },
    [announce, setCachedBookings]
  );

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedEvent || inFlightRef.current || !canPay) return;

    if (!parsedQty.ok) {
      setFieldError(parsedQty.error);
      return;
    }

    const totalCheck = computeTotalMinor(selectedEvent.ticketPriceMinor, parsedQty.value);
    if (!totalCheck.ok) {
      setFieldError(totalCheck.error);
      return;
    }

    setFieldError(null);
    setPaymentError(null);
    setDismissNotice(null);
    setUnknownOutcome(null);
    inFlightRef.current = true;
    if (isFreeEvent || reservationOnly) {
      setPaymentStep('confirming_booking');

      try {
        const response = await api.bookEvent(selectedEvent.id, parsedQty.value);
        if (!isMountedRef.current) return;
        updateCachesAfterBooking(response.booking, response.seatsAvailable);
        setReceipt({
          booking: response.booking,
          seatsAvailable: response.seatsAvailable,
          payment: null
        });
        announce(
          `Booking confirmed for ${selectedEvent.name}. Reference ${response.booking.id}.`
        );
      } catch (err) {
        if (!isMountedRef.current) return;
        handleBookingApiError(err);
      } finally {
        inFlightRef.current = false;
        if (isMountedRef.current) {
          setPaymentStep('idle');
        }
      }
      return;
    }

    await runRazorpayCheckout({
      api,
      eventId: selectedEvent.id,
      tickets: parsedQty.value,
      userEmail: user?.email,
      isActive: () => isMountedRef.current,
      onStepChange: (step) => {
        if (step === 'idle') {
          inFlightRef.current = false;
        }
        setPaymentStep(step);
      },
      onAnnounce: announce,
      onSuccess: (verified) => {
        updateCachesAfterBooking(verified.booking, verified.seatsAvailable);
        setReceipt({
          booking: verified.booking,
          seatsAvailable: verified.seatsAvailable,
          payment: verified.payment
        });
        announce(
          `Payment verified and booking confirmed for ${verified.booking.event.name}. Payment ID ${verified.payment.paymentId}.`
        );
      },
      onDismiss: () => {
        const msg = 'Payment window was closed before completion. No seats were reserved.';
        setDismissNotice(msg);
        announce(msg);
      },
      onPaymentFailed: (reason) => {
        setPaymentError(reason);
        announce(reason);
      },
      onError: (err) => {
        if (err instanceof ApiError || err instanceof UnknownOutcomeError) {
          handleBookingApiError(err);
        } else if (err instanceof Error) {
          setPaymentError(err.message);
          announce(err.message);
        } else {
          const fallbackMsg = 'Unable to initiate Razorpay Checkout. Please try again.';
          setPaymentError(fallbackMsg);
          announce(fallbackMsg);
        }
      }
    });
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

  const formattedTotal =
    estimatedTotal && estimatedTotal.ok ? formatInrFromMinor(estimatedTotal.value) : null;

  const payButtonLabel = (() => {
    if (paymentStep === 'confirming_booking') return isFreeEvent ? 'Confirming free booking…' : 'Confirming…';
    if (paymentStep === 'creating_order') return 'Preparing Razorpay order…';
    if (paymentStep === 'checkout_open') return 'Waiting for Razorpay…';
    if (paymentStep === 'verifying') return 'Verifying payment…';
    if (reservationOnly) return 'Confirm reservation';
    if (isFreeEvent) return 'Confirm free booking';
    return formattedTotal ? `Pay ${formattedTotal} with Razorpay` : 'Pay with Razorpay';
  })();

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeading
        title="Checkout &amp; Payment"
        description={receipt ? 'Your receipt is saved in My Bookings.' : 'Choose your tickets and review the total before confirming.'}
      >
        <Link to="/events" className={ui.secondary}>Back to events</Link>
      </PageHeading>

      {isLoading && events === null ? (
        <div role="status" className={`${ui.card} p-8 text-center text-sm text-ink-2`}>
          Loading checkout details…
        </div>
      ) : null}

      {loadError ? (
        <FeedbackBanner
          variant="error"
          action={
            <button
              type="button"
              onClick={() => setRefreshNonce((n) => n + 1)}
              className={`${ui.danger} min-h-9! px-3! py-1!`}
            >
              Retry
            </button>
          }
        >
          <span>{loadError}</span>
        </FeedbackBanner>
      ) : null}

      {receipt ? (
        <section aria-label="Payment receipt" className="space-y-6">
          <FeedbackBanner variant="success">
            <span>
              {receipt.payment
                ? `Payment verified for ${receipt.booking.tickets} ${receipt.booking.tickets === 1 ? 'ticket' : 'tickets'} to ${receipt.booking.event.name}.`
                : `Reserved ${receipt.booking.tickets} ${receipt.booking.tickets === 1 ? 'ticket' : 'tickets'} for ${receipt.booking.event.name}.`}
            </span>
          </FeedbackBanner>

          <article className={`${ui.card} overflow-hidden wrap-anywhere`}>
            <div className="grid grid-cols-[4.75rem_minmax(0,1fr)] sm:grid-cols-[7.5rem_minmax(0,1fr)_auto]">
              <div className="grid place-items-center border-r border-dashed border-paper/40 bg-ink py-5 text-accent-soft">
                <TicketDate startsAt={receipt.booking.event.startsAt} />
              </div>
              <div className="min-w-0 space-y-2 p-4 sm:p-6">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`${ui.tag} border border-rule bg-paper font-outlier font-normal text-ink-2`}>
                    {receipt.booking.event.code}
                  </span>
                  <span className={`${ui.tag} bg-accent-soft text-accent-soft-ink`}>
                    {receipt.payment ? 'Paid via Razorpay' : 'Confirmed'}
                  </span>
                </div>
                <h2 className={ui.itemTitle}>{receipt.booking.event.name}</h2>
                <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-2">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPinIcon className="h-4 w-4 shrink-0 text-muted" />
                    <span>{receipt.booking.event.venue}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <CalendarIcon className="h-4 w-4 shrink-0 text-muted" />
                    <span>{formatLocalDateTime(receipt.booking.event.startsAt)}</span>
                  </span>
                </div>
              </div>
              <div className="col-span-full flex flex-wrap items-center justify-between gap-3 bg-paper-2 px-4 py-3 sm:col-auto sm:flex-col sm:items-end sm:justify-center sm:border-l sm:border-dashed sm:border-rule sm:px-6">
                <div className="text-left sm:text-right">
                  <p className="text-xs text-muted">{receipt.payment ? 'Total paid' : 'Booking total'}</p>
                  <p className="font-display text-2xl font-bold tracking-tight text-ink tabular-nums">
                    {formatInrFromMinor(receipt.booking.totalPriceMinor)}
                  </p>
                </div>
              </div>
            </div>

            <dl className="grid grid-cols-1 gap-4 border-t border-dashed border-rule bg-paper p-4 text-sm sm:grid-cols-2 sm:px-6 sm:py-5 lg:grid-cols-3">
              <div>
                <dt className="text-muted">Booking reference</dt>
                <dd className="mt-0.5 break-all font-outlier text-xs text-ink tabular-nums">
                  {receipt.booking.id}
                </dd>
              </div>
              {receipt.payment ? (
                <>
                  <div>
                    <dt className="text-muted">Razorpay payment ID</dt>
                    <dd className="mt-0.5 break-all font-outlier text-xs text-ink tabular-nums">
                      {receipt.payment.paymentId}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Razorpay order ID</dt>
                    <dd className="mt-0.5 break-all font-outlier text-xs text-ink tabular-nums">
                      {receipt.payment.orderId}
                    </dd>
                  </div>
                </>
              ) : null}
              <div>
                <dt className="text-muted">Quantity</dt>
                <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                  {receipt.booking.tickets} {receipt.booking.tickets === 1 ? 'ticket' : 'tickets'}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Unit price</dt>
                <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                  {formatInrFromMinor(receipt.booking.unitPriceMinor)}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Booked at</dt>
                <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                  {formatLocalDateTime(receipt.booking.bookedAt)}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-rule bg-paper-2 px-4 py-4 sm:px-6">
              <button
                type="button"
                onClick={() => void handleCopyReference(receipt.booking.id)}
                className={ui.secondary}
              >
                {copiedReference ? 'Copied reference' : 'Copy reference'}
              </button>
              <Link to="/events" className={ui.secondary}>
                Browse events
              </Link>
              <Link to="/bookings" className={ui.primary}>
                View My Bookings
              </Link>
            </div>
          </article>
        </section>
      ) : !isLoading && !loadError && events !== null && events.length === 0 ? (
        <section className={ui.empty}>
          <h2 className="mx-auto font-display text-base font-bold text-ink">
            No upcoming events available for checkout
          </h2>
          <p className="mt-1.5 text-sm text-ink-2">
            Check back once an administrator schedules an upcoming event.
          </p>
          <div className="mt-4">
            <Link to="/events" className={ui.primary}>
              Return to upcoming events
            </Link>
          </div>
        </section>
      ) : !isLoading && !loadError && events !== null ? (
        <div className="space-y-4">
          {missingEventNotice ? (
            <FeedbackBanner variant="warning">
              <span>{missingEventNotice}</span>
            </FeedbackBanner>
          ) : null}

          {selectedEvent && !isFreeEvent && razorpayConfig?.enabled && (
            <p className="text-sm text-muted">Complete checkout within 15 minutes. Seats are allocated after payment verification.</p>
          )}
          {reservationOnly && selectedEvent ? (
            <FeedbackBanner variant="info">Reservation only. No online payment will be taken.</FeedbackBanner>
          ) : null}

          {isGatewayDisabled && selectedEvent ? (
            <FeedbackBanner
              variant="warning"
              action={
                <Link to="/events" className={ui.secondary}>
                  Browse other events
                </Link>
              }
            >
              <span>
                Online payments are unavailable right now. Please try again later.
              </span>
            </FeedbackBanner>
          ) : null}

          {paymentError ? (
            <FeedbackBanner variant="error">
              <span>{paymentError}</span>
            </FeedbackBanner>
          ) : null}

          {dismissNotice ? (
            <FeedbackBanner variant="info">
              <span>{dismissNotice}</span>
            </FeedbackBanner>
          ) : null}

          {unknownOutcome ? (
            <FeedbackBanner
              variant="warning"
              action={
                <Link to="/bookings" className={ui.secondary}>
                  Check My Bookings
                </Link>
              }
            >
              <span>{unknownOutcome}</span>
            </FeedbackBanner>
          ) : null}

          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <form
              id={checkoutFormId}
              noValidate
              onSubmit={handleSubmit}
              className={`${ui.card} min-w-0 space-y-6 p-4 wrap-anywhere sm:p-6`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-4">
                <h2 className={ui.itemTitle}>Ticket selection</h2>
                <span className={`${ui.tag} border border-rule bg-paper-2 text-ink-2`}>
                  <ShieldIcon className="mr-1.5 size-3.5 text-accent" />
                  {isFreeEvent ? 'Free entry' : reservationOnly ? 'Reservation' : 'Razorpay'}
                </span>
              </div>

              <div>
                <label htmlFor={eventSelectId} className="block text-sm font-semibold text-ink">
                  Event
                </label>
                <select
                  id={eventSelectId}
                  name="eventId"
                  disabled={isBusy}
                  value={selectedEventId}
                  onChange={(e) => {
                    setMissingEventNotice(null);
                    setSelectedEventId(e.currentTarget.value);
                    setFieldError(null);
                    setPaymentError(null);
                    setDismissNotice(null);
                    setUnknownOutcome(null);
                  }}
                  className={`${ui.input} mt-1.5`}
                >
                  {selectableEvents.length === 0 ? (
                    <option value="">No available events</option>
                  ) : null}
                  {selectableEvents.map((evt) => (
                    <option key={evt.id} value={evt.id}>
                      {evt.name} ({evt.code}) — {formatInrFromMinor(evt.ticketPriceMinor)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={qtyInputId} className="block text-sm font-semibold text-ink">
                  Ticket quantity
                </label>
                <TicketQuantity
                  id={qtyInputId}
                  available={selectedEvent?.seatsAvailable ?? 0}
                  disabled={isBusy || !selectedEvent || Boolean(unknownOutcome)}
                  value={rawQuantity}
                  errorId={fieldError ? qtyErrorId : undefined}
                  onChange={(value, badInput) => {
                    setRawQuantity(value);
                    setHasBadInput(badInput);
                    setFieldError(null);
                    setPaymentError(null);
                    setDismissNotice(null);
                  }}
                />
                {fieldError ? (
                  <p id={qtyErrorId} className="mt-1 min-h-[1lh] text-xs font-semibold text-error">
                    {fieldError}
                  </p>
                ) : estimatedTotal && !estimatedTotal.ok ? (
                  <p id={qtyErrorId} className="mt-1 min-h-[1lh] text-xs font-semibold text-error">
                    {estimatedTotal.error}
                  </p>
                ) : selectedEvent &&
                  parsedQty.ok &&
                  selectedEvent.seatsAvailable > 0 &&
                  parsedQty.value > selectedEvent.seatsAvailable ? (
                  <p className="mt-1 min-h-[1lh] text-xs font-semibold text-warning-soft-ink">
                    Only {selectedEvent.seatsAvailable}{' '}
                    {selectedEvent.seatsAvailable === 1 ? 'seat is' : 'seats are'} currently shown available.
                  </p>
                ) : (
                  <p className="mt-1 min-h-[1lh] text-xs text-muted">
                    Type a quantity or use the buttons to adjust it.
                  </p>
                )}
              </div>

              {hasStarted ? (
                <p role="alert" className="text-sm font-semibold text-error">
                  Booking is closed because this event has started.
                </p>
              ) : isSoldOut ? (
                <p role="alert" className="text-sm font-semibold text-warning-soft-ink">
                  This event is sold out with 0 seats remaining.
                </p>
              ) : null}

            </form>

            {selectedEvent ? (
              <aside aria-label="Order summary" className={`${ui.card} overflow-hidden wrap-anywhere lg:col-start-2 lg:row-span-2 lg:row-start-1`}>
                <div className="grid grid-cols-[4.75rem_minmax(0,1fr)] border-b border-dashed border-rule">
                  <div className="grid place-items-center border-r border-dashed border-paper/40 bg-ink py-5 text-accent-soft">
                    <TicketDate startsAt={selectedEvent.startsAt} />
                  </div>
                  <div className="min-w-0 space-y-2 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-outlier text-xs text-muted">{selectedEvent.code}</span>
                      <span className={`${ui.tag} bg-accent-soft text-accent-soft-ink`}>
                        {hasStarted ? 'Started' : isSoldOut ? 'Sold out' : `${selectedEvent.seatsAvailable} left`}
                      </span>
                    </div>
                    <h2 className={ui.itemTitle}>{selectedEvent.name}</h2>
                    <dl className="space-y-1.5 text-sm text-ink-2">
                      <div className="flex items-start gap-2">
                        <dt className="sr-only">Venue</dt>
                        <MapPinIcon className="mt-0.5 shrink-0 text-muted" />
                        <dd className="min-w-0 break-words">
                          {selectedEvent.venue}
                          {selectedEvent.locationLabel ? `, ${selectedEvent.locationLabel}` : ''}
                        </dd>
                      </div>
                      <div className="flex items-start gap-2">
                        <dt className="sr-only">Start time</dt>
                        <CalendarIcon className="mt-0.5 shrink-0 text-muted" />
                        <dd className="tabular-nums">{formatLocalDateTime(selectedEvent.startsAt)}</dd>
                      </div>
                    </dl>
                  </div>
                </div>

                <dl className="space-y-3 bg-paper p-4 text-sm sm:p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted">Payment method</dt>
                    <dd className="font-semibold text-ink">
                      {isFreeEvent ? 'Free reservation' : reservationOnly ? 'No payment' : 'Razorpay'}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted">Unit price</dt>
                    <dd className="font-semibold text-ink tabular-nums">
                      {formatInrFromMinor(selectedEvent.ticketPriceMinor)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted">Quantity</dt>
                    <dd className="font-semibold text-ink tabular-nums">
                      {parsedQty.ok ? parsedQty.value : '—'}
                    </dd>
                  </div>
                  <div className="-mx-4 -mb-4 flex flex-wrap items-center justify-between gap-3 bg-ink px-4 py-5 text-paper sm:-mx-5 sm:-mb-5 sm:px-5">
                    <dt className="font-semibold">Total INR</dt>
                    <dd aria-live="polite" className="font-display text-2xl font-bold tracking-tight text-accent-soft tabular-nums">
                      {formattedTotal ?? 'Not available'}
                    </dd>
                  </div>
                </dl>
              </aside>
            ) : (
              <section className={ui.empty}>
                <h2 className="mx-auto font-display text-base font-bold text-ink">
                  No available events selected
                </h2>
                <p className="mt-1.5 text-sm text-ink-2">
                  All listed events are currently sold out or have already started.
                </p>
                <div className="mt-4">
                  <Link to="/events" className={ui.secondary}>
                    Browse events
                  </Link>
                </div>
              </section>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4 wrap-anywhere lg:col-start-1 lg:row-start-2 lg:pr-6">
              <p className="text-xs text-muted">
                Receipt for <span className="font-semibold text-ink-2">{user?.email}</span>
              </p>
              <button
                form={checkoutFormId}
                type="submit"
                disabled={!canPay}
                className={`${ui.primary} min-h-12! w-full whitespace-normal! disabled:border-rule disabled:bg-paper-3 disabled:text-muted disabled:opacity-100!`}
              >
                {payButtonLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
