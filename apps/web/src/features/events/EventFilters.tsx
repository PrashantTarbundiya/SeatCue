import { useEffect, useId, useState, type FormEvent } from 'react';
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
      className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5"
    >
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
          <div className="min-w-0 lg:col-span-2">
            <label htmlFor={nameId} className="block text-xs font-medium text-stone-700">
              Event name
            </label>
            <input
              id={nameId}
              name="name"
              type="text"
              value={draft.name}
              onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Midnight Quartet"
              className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            />
          </div>

          <div className="min-w-0 lg:col-span-2">
            <label htmlFor={venueId} className="block text-xs font-medium text-stone-700">
              Venue
            </label>
            <input
              id={venueId}
              name="venue"
              type="text"
              value={draft.venue}
              onChange={(e) => setDraft((prev) => ({ ...prev, venue: e.target.value }))}
              placeholder="Harbour Hall"
              className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            />
          </div>

          <div className="min-w-0 lg:col-span-1">
            <label htmlFor={categoryId} className="block text-xs font-medium text-stone-700">
              Category
            </label>
            <select
              id={categoryId}
              name="category"
              value={draft.category}
              onChange={(e) => setDraft((prev) => ({ ...prev, category: e.target.value }))}
              className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              <option value="">All categories</option>
              {EVENT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {formatCategoryLabel(cat)}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0 lg:col-span-1">
            <label htmlFor={fromDateId} className="block text-xs font-medium text-stone-700">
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
              className="mt-1 block w-full min-w-0 rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm text-stone-900 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
            />
          </div>

          <div className="min-w-0 lg:col-span-1">
            <label htmlFor={toDateId} className="block text-xs font-medium text-stone-700">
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
              className="mt-1 block w-full min-w-0 rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm text-stone-900 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
            />
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-stone-200 pt-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-3">
            <div className="min-w-0">
              <label htmlFor={minPriceId} className="block text-xs font-medium text-stone-700">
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
                className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 tabular-nums placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600 sm:w-36"
              />
            </div>

            <div className="min-w-0">
              <label htmlFor={maxPriceId} className="block text-xs font-medium text-stone-700">
                Max price (INR)
              </label>
              <input
                id={maxPriceId}
                name="maxPrice"
                type="text"
                inputMode="decimal"
                value={draft.maxPrice}
                onChange={(e) => setDraft((prev) => ({ ...prev, maxPrice: e.target.value }))}
                placeholder="2500"
                aria-invalid={errors.maxPrice || errors.priceRange ? 'true' : undefined}
                aria-describedby={priceError ? priceErrId : undefined}
                className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 tabular-nums placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600 sm:w-36"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              <SearchIcon className="h-4 w-4" />
              <span>Apply filters</span>
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              Clear filters
            </button>
          </div>
        </div>

        {dateError || priceError ? (
          <div role="alert" className="space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
            {dateError ? <p id={dateErrId}>{dateError}</p> : null}
            {priceError ? <p id={priceErrId}>{priceError}</p> : null}
          </div>
        ) : null}
      </form>
    </section>
  );
}
