import { ui } from '../../components/ui.ts';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { SearchIcon } from '../../components/Icons.tsx';
import {
  EVENT_CATEGORIES,
  validateFilterRange,
  type FilterRangeErrors
} from '../../lib/validation.ts';
import { EMPTY_FILTER_VALUES, type FilterValues } from './filterTypes.ts';

export interface EventFiltersProps {
  appliedFilters: FilterValues;
  externalErrors?: FilterRangeErrors;
  onApply: (next: FilterValues) => void;
  onClear: () => void;
}

function formatCategoryLabel(category: string): string {
  return category.charAt(0).toUpperCase() + category.slice(1);
}

export function EventFilters({
  appliedFilters,
  externalErrors,
  onApply,
  onClear
}: EventFiltersProps) {
  const [draft, setDraft] = useState<FilterValues>(appliedFilters);
  const [errors, setErrors] = useState<FilterRangeErrors>(externalErrors ?? {});

  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (Object.keys(errors).length) errorRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [errors]);

  const nameId = useId();
  const venueId = useId();
  const categoryId = useId();
  const fromDateId = useId();
  const toDateId = useId();
  const minPriceId = useId();
  const maxPriceId = useId();
  const dateErrId = useId();
  const priceErrId = useId();

  useEffect(() => {
    setDraft(appliedFilters);
    setErrors(externalErrors ?? {});
  }, [appliedFilters, externalErrors]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateFilterRange({
      fromDate: draft.fromDate,
      toDate: draft.toDate,
      minPrice: draft.minPrice,
      maxPrice: draft.maxPrice
    });

    if (Object.keys(validation.errors).length > 0) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    onApply({
      name: draft.name.trim(),
      venue: draft.venue.trim(),
      category: draft.category,
      fromDate: draft.fromDate.trim(),
      toDate: draft.toDate.trim(),
      minPrice: draft.minPrice.trim(),
      maxPrice: draft.maxPrice.trim()
    });
  };

  const handleClear = () => {
    setDraft(EMPTY_FILTER_VALUES);
    setErrors({});
    onClear();
  };

  const dateError = errors.dateRange ?? errors.fromDate ?? errors.toDate;
  const priceError = errors.priceRange ?? errors.minPrice ?? errors.maxPrice;

  return (
    <section
      aria-label="Filter upcoming events"
      className="mx-auto max-w-3xl overflow-hidden rounded-card border border-ink/15 bg-paper shadow-xs motion-safe:transition-opacity motion-safe:duration-200 motion-safe:starting:opacity-0"
    >
      <h2 className="hidden items-center justify-between bg-accent-soft px-4 py-3 text-base font-bold tracking-tight lg:flex [@media(max-height:40rem)]:py-2">
        Filters
        <svg className="size-5 text-accent" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M6 3h8l-1 5 3 4H4l3-4-1-5ZM10 12v6" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
      </h2>
      <form noValidate onSubmit={handleSubmit} className="flex max-h-[min(70dvh,calc(100dvh-6rem))] flex-col lg:max-h-[calc(100dvh-9rem)] lg:[@media(max-height:40rem)]:max-h-[calc(100dvh-8.5rem)]">
        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain scroll-py-4 p-4 [@media(max-height:40rem)]:space-y-2 [@media(max-height:40rem)]:py-2">
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1 [@media(max-height:40rem)]:gap-y-1.5">
            <div className="min-w-0">
              <label htmlFor={nameId} className="block text-xs font-semibold text-ink-2">
                Event name
              </label>
              <input
                id={nameId}
                name="name"
                type="text"
                value={draft.name}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Search by name"
                className={`${ui.searchInput} mt-1`}
              />
            </div>

            <div className="min-w-0">
              <label htmlFor={venueId} className="block text-xs font-semibold text-ink-2">
                Venue
              </label>
              <input
                id={venueId}
                name="venue"
                type="text"
                value={draft.venue}
                onChange={(e) => setDraft((prev) => ({ ...prev, venue: e.target.value }))}
                placeholder="Search by venue"
                className={`${ui.searchInput} mt-1`}
              />
            </div>

            <div className="min-w-0">
              <label htmlFor={categoryId} className="block text-xs font-semibold text-ink-2">
                Category
              </label>
              <select
                id={categoryId}
                name="category"
                value={draft.category}
                onChange={(e) => setDraft((prev) => ({ ...prev, category: e.target.value }))}
                className={`${ui.searchInput} mt-1`}
              >
                <option value="">All categories</option>
                {EVENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {formatCategoryLabel(cat)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="border-t border-dashed border-ink/20 pt-4 [@media(max-height:40rem)]:pt-2">
            <div className="grid grid-cols-1 gap-3 min-[22rem]:grid-cols-2 md:grid-cols-4 lg:grid-cols-2 [@media(max-height:40rem)]:gap-y-1.5">
              <div className="min-w-0">
                <label htmlFor={fromDateId} className="block text-xs font-semibold text-ink-2">
                  From date
                </label>
                <input
                  id={fromDateId}
                  name="fromDate"
                  type="date"
                  value={draft.fromDate}
                  onChange={(e) => setDraft((prev) => ({ ...prev, fromDate: e.target.value }))}
                  aria-invalid={errors.fromDate || errors.dateRange ? 'true' : undefined}
                  aria-describedby={dateError ? dateErrId : undefined}
                  className={`${ui.searchInput} mt-1`}
                />
              </div>

              <div className="min-w-0">
                <label htmlFor={toDateId} className="block text-xs font-semibold text-ink-2">
                  To date
                </label>
                <input
                  id={toDateId}
                  name="toDate"
                  type="date"
                  value={draft.toDate}
                  onChange={(e) => setDraft((prev) => ({ ...prev, toDate: e.target.value }))}
                  aria-invalid={errors.toDate || errors.dateRange ? 'true' : undefined}
                  aria-describedby={dateError ? dateErrId : undefined}
                  className={`${ui.searchInput} mt-1`}
                />
              </div>

              <div className="min-w-0">
                <label htmlFor={minPriceId} className="block text-xs font-semibold text-ink-2">
                  Min price (INR)
                </label>
                <input
                  id={minPriceId}
                  name="minPrice"
                  type="text"
                  inputMode="decimal"
                  value={draft.minPrice}
                  onChange={(e) => setDraft((prev) => ({ ...prev, minPrice: e.target.value }))}
                  placeholder="0"
                  aria-invalid={errors.minPrice || errors.priceRange ? 'true' : undefined}
                  aria-describedby={priceError ? priceErrId : undefined}
                  className={`${ui.searchInput} mt-1 tabular-nums`}
                />
              </div>

              <div className="min-w-0">
                <label htmlFor={maxPriceId} className="block text-xs font-semibold text-ink-2">
                  Max price (INR)
                </label>
                <input
                  id={maxPriceId}
                  name="maxPrice"
                  type="text"
                  inputMode="decimal"
                  value={draft.maxPrice}
                  onChange={(e) => setDraft((prev) => ({ ...prev, maxPrice: e.target.value }))}
                  placeholder="Any price"
                  aria-invalid={errors.maxPrice || errors.priceRange ? 'true' : undefined}
                  aria-describedby={priceError ? priceErrId : undefined}
                  className={`${ui.searchInput} mt-1 tabular-nums`}
                />
              </div>
            </div>
          </div>

          {dateError || priceError ? (
            <div
              ref={errorRef}
              role="alert"
              className="space-y-1 rounded-control border border-error-rule bg-error-soft px-3 py-2 text-xs font-semibold text-error-soft-ink"
            >
              {dateError ? <p id={dateErrId}>{dateError}</p> : null}
              {priceError ? <p id={priceErrId}>{priceError}</p> : null}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-3 border-t border-rule bg-paper-2 px-4 py-3 [@media(max-height:40rem)]:py-1.5">
          <button type="submit" className={`${ui.primary} flex-1 px-2! max-[23rem]:text-xs!`}>
            <SearchIcon className="size-4" />
            Apply filters
          </button>
          <button type="button" onClick={handleClear} className={`${ui.link} min-h-11 text-sm`}>
            Clear filters
          </button>
        </div>
      </form>
    </section>
  );
}
