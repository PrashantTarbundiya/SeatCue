import { ui } from '../../components/ui.ts';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../../api/client.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { FeedbackBanner } from '../../components/FeedbackBanner.tsx';
import { copyTextToClipboard } from '../../lib/clipboard.ts';
import { formatLocalDateTime, isEventUpcoming } from '../../lib/datetime.ts';
import { computeTotalMinor, formatInrFromMinor } from '../../lib/money.ts';
import { LIMITS, validatePositiveWholeNumber } from '../../lib/validation.ts';
import type { BookEventResponse, EventItem } from '../../types/api.ts';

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
  const { api, announce, setCachedBookings } = useAuth();
  const [rawQuantity, setRawQuantity] = useState('1');
  const [hasBadInput, setHasBadInput] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [closedByServer, setClosedByServer] = useState(false);
  const [unknownOutcome, setUnknownOutcome] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<BookEventResponse | null>(null);
  const [copiedReference, setCopiedReference] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const inFlightRef = useRef(false);
  const qtyInputRef = useRef<HTMLInputElement | null>(null);
  const doneButtonRef = useRef<HTMLButtonElement | null>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const qtyInputId = useId();
  const qtyErrId = useId();
  const lastEventIdRef = useRef<string | null>(null);
  const receiptRef = useRef<BookEventResponse | null>(null);
  const prevReceiptRef = useRef<BookEventResponse | null>(null);
  receiptRef.current = receipt;

  useEffect(() => {
    return () => {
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
      setRawQuantity('1');
      setHasBadInput(false);
      setFieldError(null);
      setConflictError(null);
      setClosedByServer(false);
      setUnknownOutcome(null);
      setReceipt(null);
      setCopiedReference(false);
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  }, [event?.id]);

  const handleClose = () => {
    lastEventIdRef.current = null;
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
  const cannotSubmit = isSubmitting || hasStarted || isSoldOut || closedByServer || Boolean(unknownOutcome);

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
    setUnknownOutcome(null);
    inFlightRef.current = true;
    setIsSubmitting(true);

    try {
      const response = await api.bookEvent(event.id, parsedQty.value);
      setCachedBookings(null);
      setReceipt(response);
      onBooked(response);
      announce(
        `Booked ${response.booking.tickets} tickets for ${event.name}. Confirmed total ${formatInrFromMinor(response.booking.totalPriceMinor)}.`
      );
      void onRefreshCatalogue();
    } catch (err) {
      if (!(err instanceof ApiError) || err.status >= 500) {
        setCachedBookings(null);
        setUnknownOutcome(
          'We could not confirm your booking. Check My Bookings before trying again to avoid buying twice.'
        );
      } else {
        if (
          err.code === 'INSUFFICIENT_SEATS' ||
          err.code === 'EVENT_STARTED' ||
          err.code === 'EVENT_NOT_FOUND'
        ) {
          setConflictError(err.message);
          setClosedByServer(err.code !== 'INSUFFICIENT_SEATS');
          void onRefreshCatalogue();
        } else if (err.code === 'VALIDATION_ERROR') {
          setFieldError(err.fieldErrors?.tickets ?? err.message);
        } else {
          setConflictError(err.message);
        }
      }
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  const receiptEvent = receipt?.booking.event ?? event;

  return (
    <Dialog
      open={Boolean(event || receipt)}
      onClose={handleClose}
      preventClose={isSubmitting}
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
          </dl>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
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
          <div className="rounded-control bg-accent-soft flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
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

          {conflictError ? (
            <FeedbackBanner variant="error">
              <span>{conflictError}</span>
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
            <input
              ref={qtyInputRef}
              id={qtyInputId}
              name="tickets"
              disabled={closedByServer || Boolean(unknownOutcome) || isSubmitting}
              type="number"
              inputMode="numeric"
              min={LIMITS.ticketsMin}
              max={LIMITS.ticketsMax}
              step={1}
              value={rawQuantity}
              onChange={(e) => {
                setRawQuantity(e.currentTarget.value);
                setHasBadInput(e.currentTarget.validity.badInput);
                setFieldError(null);
              }}
              aria-invalid={fieldError ? 'true' : undefined}
              aria-describedby={fieldError ? qtyErrId : undefined}
              className={`${ui.input} mt-1.5 tabular-nums`}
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

          <div className="rounded-control bg-accent-soft flex items-center justify-between px-4 py-3">
            <span className="text-sm text-ink-2">Estimated total</span>
            <span className="font-display text-lg font-bold text-ink tabular-nums">
              {estimatedTotal && estimatedTotal.ok
                ? formatInrFromMinor(estimatedTotal.value)
                : 'Not available'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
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
              className={`${ui.primary} disabled:border-rule disabled:bg-paper-3 disabled:text-muted disabled:opacity-100!`}
            >
              {isSubmitting ? 'Confirming…' : 'Confirm booking'}
            </button>
          </div>
        </form>
      ) : null}
    </Dialog>
  );
}
