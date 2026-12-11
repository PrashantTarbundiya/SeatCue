import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError, UnknownOutcomeError } from '../../api/client.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { AlertIcon } from '../../components/Icons.tsx';
import { LIMITS, validatePositiveWholeNumber } from '../../lib/validation.ts';
import type { EventItem } from '../../types/api.ts';

export interface AddSeatsDialogProps {
  event: EventItem | null;
  onClose: () => void;
  onUpdated: (updated: EventItem) => void;
  onRefreshCatalogue: () => Promise<void> | void;
}

export function AddSeatsDialog({
  event,
  onClose,
  onUpdated,
  onRefreshCatalogue
}: AddSeatsDialogProps) {
  const { api, announce, setCachedEvents } = useAuth();
  const [rawSeats, setRawSeats] = useState('10');
  const [hasBadInput, setHasBadInput] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const inFlightRef = useRef(false);
  const seatsInputRef = useRef<HTMLInputElement | null>(null);
  const inputId = useId();
  const errId = useId();
  const lastIdRef = useRef<string | null>(null);

  useEffect(() => {
    const nextId = event?.id ?? null;
    if (nextId !== lastIdRef.current) {
      lastIdRef.current = nextId;
      setRawSeats('10');
      setHasBadInput(false);
      setFieldError(null);
      setServerError(null);
      setIsSubmitting(false);
      inFlightRef.current = false;
    }
  }, [event?.id]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!event || inFlightRef.current) {
      return;
    }

    const parsed = hasBadInput
      ? { ok: false as const, error: 'Seats to add must be a positive whole number.' }
      : validatePositiveWholeNumber(rawSeats, 'Seats to add');

    if (!parsed.ok) {
      setFieldError(parsed.error);
      return;
    }

    setFieldError(null);
    setServerError(null);
    inFlightRef.current = true;
    setIsSubmitting(true);

    try {
      const updated = await api.addSeats(event.id, parsed.value);
      setCachedEvents(null);
      announce(
        `Added ${parsed.value} seats to ${updated.name}. Available seats: ${updated.seatsAvailable} of ${updated.capacity}.`
      );
      onUpdated(updated);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'VALIDATION_ERROR' && err.fieldErrors?.seats) {
          setFieldError(err.fieldErrors.seats);
        } else {
          setServerError(err.message);
          if (err.code === 'EVENT_STARTED' || err.code === 'EVENT_NOT_FOUND') {
            void onRefreshCatalogue();
          }
        }
      } else if (err instanceof UnknownOutcomeError) {
        setServerError(err.message);
      } else {
        setServerError('Unable to add seats right now. Please try again.');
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
      initialFocusRef={seatsInputRef}
      title={event ? `Add seats to ${event.name}` : 'Add seats'}
      description={event ? `Event code: ${event.code}` : undefined}
    >
      {event ? (
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm">
            <div>
              <p className="text-xs text-stone-500">Current capacity</p>
              <p className="mt-0.5 font-medium text-stone-900 tabular-nums">
                Current capacity: {event.capacity}
              </p>
            </div>
            <div>
              <p className="text-xs text-stone-500">Currently available</p>
              <p className="mt-0.5 font-medium text-stone-900 tabular-nums">
                {event.seatsAvailable} seats
              </p>
            </div>
          </div>

          {serverError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-900"
            >
              <AlertIcon className="mt-0.5 shrink-0 text-red-700" />
              <span>{serverError}</span>
            </div>
          ) : null}

          <div>
            <label htmlFor={inputId} className="block text-sm font-medium text-stone-800">
              Seats to add
            </label>
            <input
              ref={seatsInputRef}
              id={inputId}
              name="seats"
              type="number"
              inputMode="numeric"
              min={LIMITS.addSeatsMin}
              max={LIMITS.addSeatsMax}
              step={1}
              value={rawSeats}
              onChange={(e) => {
                setRawSeats(e.currentTarget.value);
                setHasBadInput(e.currentTarget.validity.badInput);
                setFieldError(null);
              }}
              aria-invalid={fieldError ? 'true' : undefined}
              aria-describedby={fieldError ? errId : undefined}
              className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 tabular-nums focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
            />
            {fieldError ? (
              <p id={errId} className="mt-1.5 text-xs font-medium text-red-700">
                {fieldError}
              </p>
            ) : null}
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
              disabled={isSubmitting}
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              {isSubmitting ? 'Adding seats...' : 'Confirm add seats'}
            </button>
          </div>
        </form>
      ) : null}
    </Dialog>
  );
}
