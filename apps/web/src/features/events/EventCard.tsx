import { useId } from 'react';
import { CalendarIcon, MapPinIcon } from '../../components/Icons.tsx';
import { formatLocalDateTime, isEventUpcoming } from '../../lib/datetime.ts';
import { formatInrFromMinor } from '../../lib/money.ts';
import type { EventItem } from '../../types/api.ts';

export interface EventCardProps {
  event: EventItem;
  nowMs: number;
  onBook: (event: EventItem) => void;
}

function formatCategoryLabel(category: string): string {
  return category.charAt(0).toUpperCase() + category.slice(1);
}

export function EventCard({ event, nowMs, onBook }: EventCardProps) {
  const reasonId = useId();
  const hasStarted = !isEventUpcoming(event.startsAt, nowMs);
  const isSoldOut = event.seatsAvailable <= 0;
  const isDisabled = hasStarted || isSoldOut;

  let statusLabel = 'Available';
  let statusBadgeClass = 'border-emerald-200 bg-emerald-50 text-emerald-800';
  let disabledReason: string | null = null;

  if (hasStarted) {
    statusLabel = 'Started';
    statusBadgeClass = 'border-stone-300 bg-stone-100 text-stone-700';
    disabledReason = 'Booking closed — this event has started.';
  } else if (isSoldOut) {
    statusLabel = 'Sold out';
    statusBadgeClass = 'border-amber-200 bg-amber-50 text-amber-900';
    disabledReason = 'Sold out — 0 seats remaining.';
  }

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded border border-stone-200 bg-stone-50 px-2 py-0.5 text-xs font-medium text-stone-700">
              {formatCategoryLabel(event.category)}
            </span>
            <span className="rounded border border-stone-200 px-2 py-0.5 font-mono text-xs text-stone-600">
              {event.code}
            </span>
          </div>
          <span className={`rounded border px-2 py-0.5 text-xs font-medium ${statusBadgeClass}`}>
            {statusLabel}
          </span>
        </div>

        <h2 className="mt-3 text-lg font-medium leading-snug text-stone-900">{event.name}</h2>

        <dl className="mt-3 space-y-2 text-sm text-stone-600">
          <div className="flex items-start gap-2">
            <dt className="sr-only">Venue</dt>
            <MapPinIcon className="mt-0.5 shrink-0 text-stone-500" />
            <dd className="min-w-0 break-words">{event.venue}</dd>
          </div>
          <div className="flex items-start gap-2">
            <dt className="sr-only">Start time</dt>
            <CalendarIcon className="mt-0.5 shrink-0 text-stone-500" />
            <dd className="tabular-nums">{formatLocalDateTime(event.startsAt)}</dd>
          </div>
        </dl>
      </div>

      <div className="mt-5 border-t border-stone-200 pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs text-stone-500">Ticket price</p>
            <p className="text-lg font-medium text-stone-900 tabular-nums">
              {formatInrFromMinor(event.ticketPriceMinor)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-stone-500">Availability</p>
            <p className="text-sm font-medium text-stone-800 tabular-nums">
              {event.seatsAvailable} of {event.capacity} seats left
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isDisabled}
            aria-describedby={disabledReason ? reasonId : undefined}
            onClick={() => onBook(event)}
            className="inline-flex min-h-10 items-center justify-center rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
          >
            Book tickets
          </button>
          {disabledReason ? (
            <p id={reasonId} className="text-xs font-medium text-stone-600">
              {disabledReason}
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
