import { useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../../api/client.ts';
import { FeedbackBanner } from '../../components/FeedbackBanner.tsx';
import { isoToLocalDateTimeInput } from '../../lib/datetime.ts';
import { formatMinorToDecimalInput } from '../../lib/money.ts';
import {
  EVENT_CATEGORIES,
  LIMITS,
  validateEventForm,
  type EventFormErrors,
  type EventFormValues,
  type ParsedEventPayload
} from '../../lib/validation.ts';
import type { EventItem } from '../../types/api.ts';

export interface EventFormProps {
  mode: 'create' | 'edit';
  initialEvent?: EventItem;
  onSubmitPayload: (payload: ParsedEventPayload) => Promise<void>;
}

function buildInitialValues(initialEvent?: EventItem): EventFormValues {
  if (!initialEvent) {
    return {
      code: '',
      name: '',
      venue: '',
      category: 'concert',
      startsAtLocal: '',
      ticketPriceInr: '',
      capacity: ''
    };
  }

  return {
    code: initialEvent.code,
    name: initialEvent.name,
    venue: initialEvent.venue,
    category: initialEvent.category,
    startsAtLocal: isoToLocalDateTimeInput(initialEvent.startsAt),
    ticketPriceInr: formatMinorToDecimalInput(initialEvent.ticketPriceMinor),
    capacity: String(initialEvent.capacity)
  };
}

function mapApiFieldErrors(err: ApiError): EventFormErrors {
  const mapped: EventFormErrors = {};
  const fe = err.fieldErrors ?? {};

  if (fe.code) mapped.code = fe.code;
  if (fe.name) mapped.name = fe.name;
  if (fe.venue) mapped.venue = fe.venue;
  if (fe.category) mapped.category = fe.category;
  if (fe.startsAt) mapped.startsAtLocal = fe.startsAt;
  if (fe.ticketPriceMinor) mapped.ticketPriceInr = fe.ticketPriceMinor;
  if (fe.capacity) mapped.capacity = fe.capacity;

  if (err.code === 'EVENT_CODE_EXISTS') {
    mapped.code = err.message;
  }
  if (err.code === 'EVENT_START_LOCKED') {
    mapped.startsAtLocal =
      err.message ||
      'Start date and time cannot be modified once bookings exist for this event.';
  }

  return mapped;
}

export function EventForm({ mode, initialEvent, onSubmitPayload }: EventFormProps) {
  const [values, setValues] = useState<EventFormValues>(() => buildInitialValues(initialEvent));
  const [capacityBadInput, setCapacityBadInput] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<EventFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightRef = useRef(false);
  const capacityInputRef = useRef<HTMLInputElement | null>(null);

  const codeId = useId();
  const codeErrId = useId();
  const nameId = useId();
  const nameErrId = useId();
  const venueId = useId();
  const venueErrId = useId();
  const categoryId = useId();
  const categoryErrId = useId();
  const startsAtId = useId();
  const startsAtErrId = useId();
  const priceId = useId();
  const priceErrId = useId();
  const capacityId = useId();
  const capacityErrId = useId();

  const initialStartsAtLocal = initialEvent
    ? isoToLocalDateTimeInput(initialEvent.startsAt)
    : '';

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (inFlightRef.current) {
      return;
    }

    const preservedStartsAt =
      mode === 'edit' && initialEvent && values.startsAtLocal === initialStartsAtLocal
        ? initialEvent.startsAt
        : undefined;

    const validation = validateEventForm(values, mode, Date.now(), preservedStartsAt);
    const nextErrors: EventFormErrors = { ...validation.errors };
    const hasCapacityBadInput =
      mode === 'create' &&
      (capacityBadInput || Boolean(capacityInputRef.current?.validity.badInput));
    if (hasCapacityBadInput) {
      nextErrors.capacity = 'Starting capacity must be a whole number.';
    }
    if (Object.keys(nextErrors).length > 0 || !validation.parsed) {
      setFieldErrors(nextErrors);
      setFormError('Fix the highlighted fields before saving.');
      return;
    }

    setFieldErrors({});
    setFormError(null);
    inFlightRef.current = true;
    setIsSubmitting(true);

    try {
      await onSubmitPayload(validation.parsed);
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(mapApiFieldErrors(err));
        setFormError(err.message);
      } else if (err instanceof UnknownOutcomeError) {
        setFormError(err.message);
      } else {
        setFormError('Unable to save event changes right now. Please try again.');
      }
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
      {formError ? (
        <FeedbackBanner variant="error">
          <span>{formError}</span>
        </FeedbackBanner>
      ) : null}

      {mode === 'edit' && initialEvent ? (
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-stone-500">Inventory capacity (read-only)</p>
            <p className="mt-0.5 font-medium text-stone-900 tabular-nums">
              Capacity: {initialEvent.capacity}
            </p>
          </div>
          <div>
            <p className="text-xs text-stone-500">Seats currently available (read-only)</p>
            <p className="mt-0.5 font-medium text-stone-900 tabular-nums">
              Available: {initialEvent.seatsAvailable}
            </p>
          </div>
          <p className="text-xs text-stone-600 sm:col-span-2">
            Use Add seats on the Admin events page to increase capacity. Start date and time cannot
            be changed once bookings exist.
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={codeId} className="block text-sm font-medium text-stone-800">
            Event code
          </label>
          <input
            id={codeId}
            name="code"
            type="text"
            maxLength={LIMITS.codeMax}
            value={values.code}
            onChange={(e) => setValues((prev) => ({ ...prev, code: e.target.value }))}
            placeholder="MQ-01"
            aria-invalid={fieldErrors.code ? 'true' : undefined}
            aria-describedby={fieldErrors.code ? codeErrId : undefined}
            className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-sm uppercase text-stone-900 placeholder:normal-case placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
          />
          {fieldErrors.code ? (
            <p id={codeErrId} className="mt-1.5 text-xs font-medium text-red-700">
              {fieldErrors.code}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor={categoryId} className="block text-sm font-medium text-stone-800">
            Category
          </label>
          <select
            id={categoryId}
            name="category"
            value={values.category}
            onChange={(e) => setValues((prev) => ({ ...prev, category: e.target.value }))}
            aria-invalid={fieldErrors.category ? 'true' : undefined}
            aria-describedby={fieldErrors.category ? categoryErrId : undefined}
            className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
          >
            {EVENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat.charAt(0).toUpperCase() + cat.slice(1)}
              </option>
            ))}
          </select>
          {fieldErrors.category ? (
            <p id={categoryErrId} className="mt-1.5 text-xs font-medium text-red-700">
              {fieldErrors.category}
            </p>
          ) : null}
        </div>
      </div>

      <div>
        <label htmlFor={nameId} className="block text-sm font-medium text-stone-800">
          Event name
        </label>
        <input
          id={nameId}
          name="name"
          type="text"
          maxLength={LIMITS.nameMax}
          value={values.name}
          onChange={(e) => setValues((prev) => ({ ...prev, name: e.target.value }))}
          placeholder="Midnight Quartet"
          aria-invalid={fieldErrors.name ? 'true' : undefined}
          aria-describedby={fieldErrors.name ? nameErrId : undefined}
          className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
        />
        {fieldErrors.name ? (
          <p id={nameErrId} className="mt-1.5 text-xs font-medium text-red-700">
            {fieldErrors.name}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor={venueId} className="block text-sm font-medium text-stone-800">
          Venue
        </label>
        <input
          id={venueId}
          name="venue"
          type="text"
          maxLength={LIMITS.venueMax}
          value={values.venue}
          onChange={(e) => setValues((prev) => ({ ...prev, venue: e.target.value }))}
          placeholder="Harbour Hall"
          aria-invalid={fieldErrors.venue ? 'true' : undefined}
          aria-describedby={fieldErrors.venue ? venueErrId : undefined}
          className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
        />
        {fieldErrors.venue ? (
          <p id={venueErrId} className="mt-1.5 text-xs font-medium text-red-700">
            {fieldErrors.venue}
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={startsAtId} className="block text-sm font-medium text-stone-800">
            Start date and time
          </label>
          <input
            id={startsAtId}
            name="startsAtLocal"
            type="datetime-local"
            value={values.startsAtLocal}
            onChange={(e) => setValues((prev) => ({ ...prev, startsAtLocal: e.target.value }))}
            aria-invalid={fieldErrors.startsAtLocal ? 'true' : undefined}
            aria-describedby={fieldErrors.startsAtLocal ? startsAtErrId : undefined}
            className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
          />
          {fieldErrors.startsAtLocal ? (
            <p id={startsAtErrId} className="mt-1.5 text-xs font-medium text-red-700">
              {fieldErrors.startsAtLocal}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor={priceId} className="block text-sm font-medium text-stone-800">
            Ticket price (INR)
          </label>
          <input
            id={priceId}
            name="ticketPriceInr"
            type="text"
            inputMode="decimal"
            value={values.ticketPriceInr}
            onChange={(e) => setValues((prev) => ({ ...prev, ticketPriceInr: e.target.value }))}
            placeholder="750 or 750.50"
            aria-invalid={fieldErrors.ticketPriceInr ? 'true' : undefined}
            aria-describedby={fieldErrors.ticketPriceInr ? priceErrId : undefined}
            className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 tabular-nums placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
          />
          {fieldErrors.ticketPriceInr ? (
            <p id={priceErrId} className="mt-1.5 text-xs font-medium text-red-700">
              {fieldErrors.ticketPriceInr}
            </p>
          ) : null}
        </div>
      </div>

      {mode === 'create' ? (
        <div>
          <label htmlFor={capacityId} className="block text-sm font-medium text-stone-800">
            Starting capacity
          </label>
          <input
            ref={capacityInputRef}
            id={capacityId}
            name="capacity"
            type="number"
            inputMode="numeric"
            min={LIMITS.capacityMin}
            max={LIMITS.capacityMax}
            step={1}
            value={values.capacity}
            onChange={(e) => {
              const nextCapacity = e.currentTarget.value;
              const isBadInput = e.currentTarget.validity.badInput;
              setValues((prev) => ({ ...prev, capacity: nextCapacity }));
              setCapacityBadInput(isBadInput);
            }}
            placeholder="50"
            aria-invalid={fieldErrors.capacity ? 'true' : undefined}
            aria-describedby={fieldErrors.capacity ? capacityErrId : undefined}
            className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 tabular-nums placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600 sm:max-w-xs"
          />
          {fieldErrors.capacity ? (
            <p id={capacityErrId} className="mt-1.5 text-xs font-medium text-red-700">
              {fieldErrors.capacity}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-stone-200 pt-4">
        <Link
          to="/admin/events"
          className="inline-flex min-h-10 items-center justify-center rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
        >
          Cancel
        </Link>
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex min-h-10 items-center justify-center rounded-lg bg-red-700 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
        >
          {isSubmitting
            ? 'Saving...'
            : mode === 'create'
              ? 'Create event'
              : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
