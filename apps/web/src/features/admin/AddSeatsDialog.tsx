import { ui } from '../../components/ui.ts';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError, UnknownOutcomeError } from '../../api/client.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { FeedbackBanner } from '../../components/FeedbackBanner.tsx';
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

  const preview = validatePositiveWholeNumber(rawSeats, 'Seats to add');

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
          <div className="flex flex-wrap justify-between gap-2 text-sm font-semibold tabular-nums">
            <p>Current capacity: {event.capacity}</p>
            <p>{event.seatsAvailable} seats available</p>
          </div>

          {serverError ? (
            <FeedbackBanner variant="error">
              <span>{serverError}</span>
            </FeedbackBanner>
          ) : null}

          <div>
            <label htmlFor={inputId} className="block text-sm font-semibold text-ink">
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
              className={`${ui.input} mt-1.5 tabular-nums`}
            />
            <p
              id={fieldError ? errId : undefined}
              className="mt-1 min-h-[1lh] text-xs font-semibold text-error"
            >
              {fieldError ?? ''}
            </p>
          </div>

          {preview.ok && !hasBadInput && event.capacity + preview.value <= LIMITS.capacityMax ? (
            <div aria-live="polite" className="rounded-control bg-accent-soft p-4 text-sm text-accent-soft-ink">
              <p>After adding {preview.value} {preview.value === 1 ? 'seat' : 'seats'}</p>
              <p className="mt-1 text-xl font-bold tabular-nums">
                {event.seatsAvailable + preview.value} of {event.capacity + preview.value} seats available
              </p>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className={ui.secondary}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={ui.primary}
            >
              {isSubmitting ? 'Adding seats…' : 'Confirm add seats'}
            </button>
          </div>
        </form>
      ) : null}
    </Dialog>
  );
}
