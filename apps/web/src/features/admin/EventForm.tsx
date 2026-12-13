import { ui } from '../../components/ui.ts';
import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../../api/client.ts';
import { FeedbackBanner } from '../../components/FeedbackBanner.tsx';
import { isoToLocalDateTimeInput } from '../../lib/datetime.ts';
import { CITY_PRESETS, type CityPreset } from '../../lib/geo.ts';
import { formatMinorToDecimalInput } from '../../lib/money.ts';
import {
  EVENT_CATEGORIES,
  LIMITS,
  validateEventForm,
  type EventFormErrors,
  type EventFormValues,
  type ParsedEventPayload
} from '../../lib/validation.ts';
import type { EventItem, GeoCoordinates } from '../../types/api.ts';
import { EventLeafletMap } from '../map/EventLeafletMap.tsx';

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
      capacity: '',
      latitude: '',
      longitude: '',
      locationLabel: ''
    };
  }

  return {
    code: initialEvent.code,
    name: initialEvent.name,
    venue: initialEvent.venue,
    category: initialEvent.category,
    startsAtLocal: isoToLocalDateTimeInput(initialEvent.startsAt),
    ticketPriceInr: formatMinorToDecimalInput(initialEvent.ticketPriceMinor),
    capacity: String(initialEvent.capacity),
    latitude: initialEvent.latitude !== undefined ? String(initialEvent.latitude) : '',
    longitude: initialEvent.longitude !== undefined ? String(initialEvent.longitude) : '',
    locationLabel: initialEvent.locationLabel ?? ''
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
  if (fe.latitude) mapped.latitude = fe.latitude;
  if (fe.longitude) mapped.longitude = fe.longitude;
  if (fe.locationLabel) mapped.locationLabel = fe.locationLabel;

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
  const codeInputRef = useRef<HTMLInputElement | null>(null);
  const categorySelectRef = useRef<HTMLSelectElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const venueInputRef = useRef<HTMLInputElement | null>(null);
  const startsAtInputRef = useRef<HTMLInputElement | null>(null);
  const priceInputRef = useRef<HTMLInputElement | null>(null);
  const capacityInputRef = useRef<HTMLInputElement | null>(null);
  const latitudeInputRef = useRef<HTMLInputElement | null>(null);
  const longitudeInputRef = useRef<HTMLInputElement | null>(null);
  const locationLabelInputRef = useRef<HTMLInputElement | null>(null);

  const codeId = useId();
  const codeErrId = useId();
  const nameId = useId();
  const nameErrId = useId();
  const venueId = useId();
  const venueErrId = useId();
  const categoryId = useId();
  const categoryErrId = useId();
  const startsAtId = useId();
  const startsAtHintId = useId();
  const startsAtErrId = useId();
  const priceId = useId();
  const priceErrId = useId();
  const capacityId = useId();
  const capacityErrId = useId();
  const latitudeId = useId();
  const latitudeErrId = useId();
  const longitudeId = useId();
  const longitudeErrId = useId();
  const locationLabelId = useId();
  const locationLabelErrId = useId();

  const initialStartsAtLocal = initialEvent
    ? isoToLocalDateTimeInput(initialEvent.startsAt)
    : '';
  const hadInitialCoordinates = Boolean(
    initialEvent && initialEvent.latitude !== undefined && initialEvent.longitude !== undefined
  );
  const hadInitialLocationLabel = Boolean(
    initialEvent && initialEvent.locationLabel !== undefined
  );
  const bookedSeatsCount =
    mode === 'edit' && initialEvent && initialEvent.seatsAvailable < initialEvent.capacity
      ? initialEvent.capacity - initialEvent.seatsAvailable
      : 0;
  const startsAtDescribedBy = [
    bookedSeatsCount > 0 ? startsAtHintId : null,
    fieldErrors.startsAtLocal ? startsAtErrId : null
  ]
    .filter(Boolean)
    .join(' ');

  const pickedLocation = useMemo<GeoCoordinates | null>(() => {
    const latStr = (values.latitude ?? '').trim();
    const lngStr = (values.longitude ?? '').trim();
    if (!latStr || !lngStr) {
      return null;
    }
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return null;
    }
    return { lat, lng };
  }, [values.latitude, values.longitude]);

  const handleSelectCityPreset = (city: CityPreset) => {
    setValues((prev) => ({
      ...prev,
      latitude: String(city.lat),
      longitude: String(city.lng),
      locationLabel: (prev.locationLabel ?? '').trim() ? prev.locationLabel : city.label
    }));
    setFieldErrors((prev) => ({
      ...prev,
      latitude: undefined,
      longitude: undefined,
      locationLabel: undefined
    }));
  };

  const handlePickMapCoordinates = (lat: number, lng: number) => {
    setValues((prev) => ({
      ...prev,
      latitude: String(lat),
      longitude: String(lng)
    }));
    setFieldErrors((prev) => ({
      ...prev,
      latitude: undefined,
      longitude: undefined
    }));
  };

  const handleClearPin = () => {
    setValues((prev) => ({
      ...prev,
      latitude: '',
      longitude: '',
      locationLabel: ''
    }));
    setFieldErrors((prev) => ({
      ...prev,
      latitude: undefined,
      longitude: undefined,
      locationLabel: undefined
    }));
  };

  const focusFirstInvalidField = (errors: EventFormErrors) => {
    if (errors.code) codeInputRef.current?.focus();
    else if (errors.category) categorySelectRef.current?.focus();
    else if (errors.name) nameInputRef.current?.focus();
    else if (errors.venue) venueInputRef.current?.focus();
    else if (errors.startsAtLocal) startsAtInputRef.current?.focus();
    else if (errors.ticketPriceInr) priceInputRef.current?.focus();
    else if (errors.capacity) capacityInputRef.current?.focus();
    else if (errors.latitude) latitudeInputRef.current?.focus();
    else if (errors.longitude) longitudeInputRef.current?.focus();
    else if (errors.locationLabel) locationLabelInputRef.current?.focus();
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (inFlightRef.current) {
      return;
    }

    const preservedStartsAt =
      mode === 'edit' && initialEvent && values.startsAtLocal === initialStartsAtLocal
        ? initialEvent.startsAt
        : undefined;

    const validation = validateEventForm(values, mode, Date.now(), preservedStartsAt, {
      hadCoordinates: hadInitialCoordinates,
      hadLocationLabel: hadInitialLocationLabel
    });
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
      focusFirstInvalidField(nextErrors);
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
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
      {formError ? (
        <FeedbackBanner variant="error">
          <span>{formError}</span>
        </FeedbackBanner>
      ) : null}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className={`${ui.card} min-w-0 space-y-5 p-4 sm:p-6`}>
          <h2 className={`${ui.itemTitle} border-b border-rule pb-4`}>Event details</h2>
          {mode === 'edit' && initialEvent ? (
            <div className="grid grid-cols-1 gap-3 rounded-control bg-accent-soft p-4 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted">Inventory capacity (read-only)</p>
                <p className="mt-0.5 font-semibold text-ink tabular-nums">
                  Capacity: {initialEvent.capacity}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted">Seats currently available (read-only)</p>
                <p className="mt-0.5 font-semibold text-ink tabular-nums">
                  Available: {initialEvent.seatsAvailable}
                </p>
              </div>
              <p className="text-xs text-ink-2 sm:col-span-2">
                Use Add seats on the Admin events page to increase capacity. Start date and time cannot
                be changed once bookings exist.
              </p>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={codeId} className="block text-sm font-semibold text-ink">
                Event code
              </label>
              <input
                ref={codeInputRef}
                id={codeId}
                name="code"
                type="text"
                maxLength={LIMITS.codeMax}
                value={values.code}
                onChange={(e) => setValues((prev) => ({ ...prev, code: e.target.value }))}
                placeholder="MQ-01"
                aria-invalid={fieldErrors.code ? 'true' : undefined}
                aria-describedby={fieldErrors.code ? codeErrId : undefined}
                className={`${ui.input} mt-1.5 font-outlier`}
              />
              <p
                id={fieldErrors.code ? codeErrId : undefined}
                className="mt-1 text-xs font-semibold text-error empty:hidden"
              >
                {fieldErrors.code ?? ''}
              </p>
            </div>

            <div>
              <label htmlFor={categoryId} className="block text-sm font-semibold text-ink">
                Category
              </label>
              <select
                ref={categorySelectRef}
                id={categoryId}
                name="category"
                value={values.category}
                onChange={(e) => setValues((prev) => ({ ...prev, category: e.target.value }))}
                aria-invalid={fieldErrors.category ? 'true' : undefined}
                aria-describedby={fieldErrors.category ? categoryErrId : undefined}
                className={`${ui.input} mt-1.5`}
              >
                {EVENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat.charAt(0).toUpperCase() + cat.slice(1)}
                  </option>
                ))}
              </select>
              <p
                id={fieldErrors.category ? categoryErrId : undefined}
                className="mt-1 text-xs font-semibold text-error empty:hidden"
              >
                {fieldErrors.category ?? ''}
              </p>
            </div>
          </div>

          <div>
            <label htmlFor={nameId} className="block text-sm font-semibold text-ink">
              Event name
            </label>
            <input
              ref={nameInputRef}
              id={nameId}
              name="name"
              type="text"
              maxLength={LIMITS.nameMax}
              value={values.name}
              onChange={(e) => setValues((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Midnight Quartet"
              aria-invalid={fieldErrors.name ? 'true' : undefined}
              aria-describedby={fieldErrors.name ? nameErrId : undefined}
              className={`${ui.input} mt-1.5`}
            />
            <p
              id={fieldErrors.name ? nameErrId : undefined}
              className="mt-1 text-xs font-semibold text-error empty:hidden"
            >
              {fieldErrors.name ?? ''}
            </p>
          </div>

          <div>
            <label htmlFor={venueId} className="block text-sm font-semibold text-ink">
              Venue
            </label>
            <input
              ref={venueInputRef}
              id={venueId}
              name="venue"
              type="text"
              maxLength={LIMITS.venueMax}
              value={values.venue}
              onChange={(e) => setValues((prev) => ({ ...prev, venue: e.target.value }))}
              placeholder="Harbour Hall"
              aria-invalid={fieldErrors.venue ? 'true' : undefined}
              aria-describedby={fieldErrors.venue ? venueErrId : undefined}
              className={`${ui.input} mt-1.5`}
            />
            <p
              id={fieldErrors.venue ? venueErrId : undefined}
              className="mt-1 text-xs font-semibold text-error empty:hidden"
            >
              {fieldErrors.venue ?? ''}
            </p>
          </div>

          <h2 className={`${ui.itemTitle} border-t border-rule pt-5`}>Schedule and pricing</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={startsAtId} className="block text-sm font-semibold text-ink">
                Start date and time
              </label>
              <input
                ref={startsAtInputRef}
                id={startsAtId}
                name="startsAtLocal"
                type="datetime-local"
                value={values.startsAtLocal}
                onChange={(e) => setValues((prev) => ({ ...prev, startsAtLocal: e.target.value }))}
                aria-invalid={fieldErrors.startsAtLocal ? 'true' : undefined}
                aria-describedby={startsAtDescribedBy || undefined}
                className={`${ui.input} mt-1.5`}
              />
              {bookedSeatsCount > 0 ? (
                <p
                  id={startsAtHintId}
                  className="mt-1 text-xs font-semibold text-warning-soft-ink"
                >
                  Start date and time are locked because {bookedSeatsCount}{' '}
                  {bookedSeatsCount === 1 ? 'ticket is' : 'tickets are'} already booked.
                </p>
              ) : null}
              <p
                id={fieldErrors.startsAtLocal ? startsAtErrId : undefined}
                className="mt-1 text-xs font-semibold text-error empty:hidden"
              >
                {fieldErrors.startsAtLocal ?? ''}
              </p>
            </div>

            <div>
              <label htmlFor={priceId} className="block text-sm font-semibold text-ink">
                Ticket price (INR)
              </label>
              <input
                ref={priceInputRef}
                id={priceId}
                name="ticketPriceInr"
                type="text"
                inputMode="decimal"
                value={values.ticketPriceInr}
                onChange={(e) => setValues((prev) => ({ ...prev, ticketPriceInr: e.target.value }))}
                placeholder="750 or 750.50"
                aria-invalid={fieldErrors.ticketPriceInr ? 'true' : undefined}
                aria-describedby={fieldErrors.ticketPriceInr ? priceErrId : undefined}
                className={`${ui.input} mt-1.5 tabular-nums`}
              />
              <p
                id={fieldErrors.ticketPriceInr ? priceErrId : undefined}
                className="mt-1 text-xs font-semibold text-error empty:hidden"
              >
                {fieldErrors.ticketPriceInr ?? ''}
              </p>
            </div>
          </div>

          {mode === 'create' ? (
            <div>
              <label htmlFor={capacityId} className="block text-sm font-semibold text-ink">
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
                className={`${ui.input} mt-1.5 tabular-nums sm:max-w-xs`}
              />
              <p
                id={fieldErrors.capacity ? capacityErrId : undefined}
                className="mt-1 text-xs font-semibold text-error empty:hidden"
              >
                {fieldErrors.capacity ?? ''}
              </p>
            </div>
          ) : null}
        </div>

        <fieldset className="min-w-0 space-y-4 rounded-card border border-ink/15 bg-paper-2 p-4 sm:p-6">
          <legend className="sr-only">Venue map pin (optional)</legend>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className={ui.itemTitle}>Venue map pin <span className="text-sm font-normal tracking-normal text-muted">(optional)</span></h2>
            <span className={`${ui.tag} ${pickedLocation ? 'bg-accent-soft text-accent-soft-ink' : 'bg-paper-3 text-muted'}`}>
              {pickedLocation ? 'Pinned' : 'No pin'}
            </span>
          </div>
          <p className="text-sm text-ink-2">Choose a city, then select the entrance on the map or enter coordinates below.</p>
          <div className="flex flex-wrap items-center gap-2">
            {CITY_PRESETS.map((city) => (
              <button
                key={city.id}
                type="button"
                onClick={() => handleSelectCityPreset(city)}
                className={`${ui.secondary} min-h-10! px-3! py-1!`}
              >
                {city.name}
              </button>
            ))}
            <button
              type="button"
              onClick={handleClearPin}
              className={`${ui.danger} min-h-10! px-3! py-1!`}
            >
              Clear pin
            </button>
          </div>

          <EventLeafletMap
            mode="picker"
            pickedLocation={pickedLocation}
            onPickCoordinates={handlePickMapCoordinates}
            heightClassName="h-64 xl:h-72"
            title="Coordinate map picker"
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={latitudeId} className="block text-sm font-semibold text-ink">
                Latitude
              </label>
              <input
                ref={latitudeInputRef}
                id={latitudeId}
                name="latitude"
                type="text"
                inputMode="decimal"
                value={values.latitude ?? ''}
                onChange={(e) => setValues((prev) => ({ ...prev, latitude: e.target.value }))}
                placeholder="18.9220"
                aria-invalid={fieldErrors.latitude ? 'true' : undefined}
                aria-describedby={fieldErrors.latitude ? latitudeErrId : undefined}
                className={`${ui.input} mt-1.5 tabular-nums`}
              />
              <p
                id={fieldErrors.latitude ? latitudeErrId : undefined}
                className="mt-1 text-xs font-semibold text-error empty:hidden"
              >
                {fieldErrors.latitude ?? ''}
              </p>
            </div>

            <div>
              <label htmlFor={longitudeId} className="block text-sm font-semibold text-ink">
                Longitude
              </label>
              <input
                ref={longitudeInputRef}
                id={longitudeId}
                name="longitude"
                type="text"
                inputMode="decimal"
                value={values.longitude ?? ''}
                onChange={(e) => setValues((prev) => ({ ...prev, longitude: e.target.value }))}
                placeholder="72.8347"
                aria-invalid={fieldErrors.longitude ? 'true' : undefined}
                aria-describedby={fieldErrors.longitude ? longitudeErrId : undefined}
                className={`${ui.input} mt-1.5 tabular-nums`}
              />
              <p
                id={fieldErrors.longitude ? longitudeErrId : undefined}
                className="mt-1 text-xs font-semibold text-error empty:hidden"
              >
                {fieldErrors.longitude ?? ''}
              </p>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor={locationLabelId} className="block text-sm font-semibold text-ink">
                Location label
              </label>
              <input
                ref={locationLabelInputRef}
                id={locationLabelId}
                name="locationLabel"
                type="text"
                maxLength={LIMITS.locationLabelMax}
                value={values.locationLabel ?? ''}
                onChange={(e) => setValues((prev) => ({ ...prev, locationLabel: e.target.value }))}
                placeholder="Colaba Waterfront, Mumbai"
                aria-invalid={fieldErrors.locationLabel ? 'true' : undefined}
                aria-describedby={fieldErrors.locationLabel ? locationLabelErrId : undefined}
                className={`${ui.input} mt-1.5`}
              />
              <p
                id={fieldErrors.locationLabel ? locationLabelErrId : undefined}
                className="mt-1 text-xs font-semibold text-error empty:hidden"
              >
                {fieldErrors.locationLabel ?? ''}
              </p>
            </div>
          </div>
        </fieldset>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-dashed border-ink/30 pt-5 max-sm:[&>*]:grow">
        <Link to="/admin/events" className={ui.secondary}>
          Cancel
        </Link>
        <button type="submit" disabled={isSubmitting} className={ui.primary}>
          {isSubmitting
            ? 'Saving…'
            : mode === 'create'
              ? 'Create event'
              : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
