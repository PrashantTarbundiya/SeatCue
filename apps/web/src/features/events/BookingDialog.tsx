import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../../api/client.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { AlertIcon, CheckCircleIcon } from '../../components/Icons.tsx';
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
  const [unknownOutcome, setUnknownOutcome] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<BookEventResponse | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const inFlightRef = useRef(false);
  const qtyInputRef = useRef<HTMLInputElement | null>(null);
  const qtyInputId = useId();
  const qtyErrId = useId();
  const lastEventIdRef = useRef<string | null>(null);

  useEffect(() => {
    const nextId = event?.id ?? null;
    if (nextId !== lastEventIdRef.current) {
      lastEventIdRef.current = nextId;
      setRawQuantity('1');
      setHasBadInput(false);
      setFieldError(null);
      setConflictError(null);
      setUnknownOutcome(null);
      setReceipt(null);
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  }, [event?.id]);

  const parsedQty = hasBadInput
    ? { ok: false as const, error: 'Ticket quantity must be a whole number.' }
    : validatePositiveWholeNumber(rawQuantity, 'Ticket quantity');

  const estimatedTotal =
    event && parsedQty.ok ? computeTotalMinor(event.ticketPriceMinor, parsedQty.value) : null;

  const hasStarted = event ? !isEventUpcoming(event.startsAt, nowMs) : false;
  const isSoldOut = event ? event.seatsAvailable <= 0 : false;
  const cannotSubmit = isSubmitting || hasStarted || isSoldOut;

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
      if (err instanceof UnknownOutcomeError || (err instanceof ApiError && err.status >= 500)) {
        setUnknownOutcome(
          'Your booking outcome could not be confirmed because the server or network timed out. Check My Bookings to see if the purchase went through before trying again.'
        );
      } else if (err instanceof ApiError) {
        if (err.code === 'INSUFFICIENT_SEATS' || err.code === 'EVENT_STARTED' || err.code === 'EVENT_NOT_FOUND') {
          setConflictError(err.message);
          void onRefreshCatalogue();
        } else if (err.code === 'VALIDATION_ERROR') {
          setFieldError(err.fieldErrors?.tickets ?? err.message);
        } else {
          setConflictError(err.message);
        }
      } else {
        setUnknownOutcome(
          'Your booking outcome could not be confirmed. Check My Bookings before trying again.'
        );
      }
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={Boolean(event)}
      onClose={onClose}
      preventClose={isSubmitting}
      initialFocusRef={qtyInputRef}
      title={receipt ? 'Booking confirmed' : event ? `Book ${event.name}` : 'Book tickets'}
      description={
        event
          ? `${event.code} · ${event.venue} · ${formatLocalDateTime(event.startsAt)}`
          : undefined
      }
    >
      {event && receipt ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-900">
            <CheckCircleIcon className="mt-0.5 shrink-0 text-emerald-700" />
            <span>
              Reserved {receipt.booking.tickets}{' '}
              {receipt.booking.tickets === 1 ? 'ticket' : 'tickets'} for {event.name}.
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4 text-sm">
            <div>
              <dt className="text-xs text-stone-500">Booking ID</dt>
              <dd className="mt-0.5 break-all font-mono text-xs text-stone-900">
                {receipt.booking.id}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Booked at</dt>
              <dd className="mt-0.5 text-xs text-stone-900 tabular-nums">
                {formatLocalDateTime(receipt.booking.bookedAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Unit price</dt>
              <dd className="mt-0.5 font-medium text-stone-900 tabular-nums">
                {formatInrFromMinor(receipt.booking.unitPriceMinor)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Confirmed total</dt>
              <dd className="mt-0.5 text-base font-semibold text-stone-900 tabular-nums">
                {formatInrFromMinor(receipt.booking.totalPriceMinor)}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <Link
              to="/bookings"
              onClick={onClose}
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              View My Bookings
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              Done
            </button>
          </div>
        </div>
      ) : event ? (
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm">
            <div>
              <p className="text-xs text-stone-500">Unit price</p>
              <p className="font-medium text-stone-900 tabular-nums">
                {formatInrFromMinor(event.ticketPriceMinor)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-stone-500">Remaining</p>
              <p className="font-medium text-stone-900 tabular-nums">
                {event.seatsAvailable} of {event.capacity} seats left
              </p>
            </div>
          </div>

          {conflictError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-900"
            >
              <AlertIcon className="mt-0.5 shrink-0 text-red-700" />
              <span>{conflictError}</span>
            </div>
          ) : null}

          {unknownOutcome ? (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-3 text-sm text-amber-950"
            >
              <div className="flex items-start gap-2.5">
                <AlertIcon className="mt-0.5 shrink-0 text-amber-800" />
                <span>{unknownOutcome}</span>
              </div>
              <div>
                <Link
                  to="/bookings"
                  onClick={onClose}
                  className="inline-flex font-medium text-amber-950 underline underline-offset-4 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                >
                  Check My Bookings
                </Link>
              </div>
            </div>
          ) : null}

          {hasStarted ? (
            <p role="alert" className="text-sm font-medium text-red-700">
              Booking is closed because this event has started.
            </p>
          ) : isSoldOut ? (
            <p role="alert" className="text-sm font-medium text-amber-900">
              This event is sold out with 0 seats remaining.
            </p>
          ) : null}

          <div>
            <label htmlFor={qtyInputId} className="block text-sm font-medium text-stone-800">
              Ticket quantity
            </label>
            <input
              ref={qtyInputRef}
              id={qtyInputId}
              name="tickets"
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
              className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 tabular-nums focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
            />
            {fieldError ? (
              <p id={qtyErrId} className="mt-1.5 text-xs font-medium text-red-700">
                {fieldError}
              </p>
            ) : estimatedTotal && !estimatedTotal.ok ? (
              <p id={qtyErrId} className="mt-1.5 text-xs font-medium text-red-700">
                {estimatedTotal.error}
              </p>
            ) : parsedQty.ok && event.seatsAvailable > 0 && parsedQty.value > event.seatsAvailable ? (
              <p className="mt-1.5 text-xs text-amber-800">
                Only {event.seatsAvailable}{' '}
                {event.seatsAvailable === 1 ? 'seat is' : 'seats are'} currently shown available.
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-4 py-3">
            <span className="text-sm text-stone-600">Estimated total</span>
            <span className="text-lg font-semibold text-stone-900 tabular-nums">
              {estimatedTotal && estimatedTotal.ok
                ? formatInrFromMinor(estimatedTotal.value)
                : '—'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={cannotSubmit}
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              {isSubmitting ? 'Confirming...' : 'Confirm booking'}
            </button>
          </div>
        </form>
      ) : null}
    </Dialog>
  );
}
