import { ui } from '../../components/ui.ts';
import { useId } from 'react';
import { CalendarIcon, MapPinIcon } from '../../components/Icons.tsx';
import { formatLocalDateTime, isEventUpcoming } from '../../lib/datetime.ts';
import { formatDistanceKm, hasCoordinates } from '../../lib/geo.ts';
import { formatInrFromMinor } from '../../lib/money.ts';
import type { EventItem } from '../../types/api.ts';
import { EventArt } from './EventArt.tsx';

export interface EventCardProps {
  event: EventItem;
  nowMs: number;
  onBook: (event: EventItem) => void;
  onCheckOnMap?: (event: EventItem) => void;
}

function formatCategoryLabel(category: string): string {
  return category.charAt(0).toUpperCase() + category.slice(1);
}

export function EventCard({ event, nowMs, onBook, onCheckOnMap }: EventCardProps) {
  const reasonId = useId();
  const hasStarted = !isEventUpcoming(event.startsAt, nowMs);
  const isSoldOut = event.seatsAvailable <= 0;
  const isDisabled = hasStarted || isSoldOut;
  const isPinned = hasCoordinates(event);

  let statusLabel = 'Available';
  let statusBadgeClass = 'bg-accent-soft text-accent-soft-ink';
  let disabledReason: string | null = null;

  if (hasStarted) {
    statusLabel = 'Started';
    statusBadgeClass = 'border border-rule bg-paper-3 text-ink-2';
    disabledReason = 'Booking closed — this event has started.';
  } else if (isSoldOut) {
    statusLabel = 'Sold out';
    statusBadgeClass = 'border border-warning-rule bg-warning-soft text-warning-soft-ink';
    disabledReason = 'Sold out — 0 seats remaining.';
  }

  return (
    <article className={`${ui.card} flex flex-col justify-between gap-5 px-(--inset) pb-(--inset) wrap-anywhere transition-colors duration-120 [--inset:clamp(1rem,1.55vw,1.5rem)] focus-within:border-accent hover:border-accent`}>
      <div>
        <EventArt category={event.category} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-ink-2">
              {formatCategoryLabel(event.category)}
            </span>
            <span className="font-outlier text-xs text-muted">
              {event.code}
            </span>
          </div>
          <span className={`${ui.tag} ${statusBadgeClass}`}>{statusLabel}</span>
        </div>

        <h2 className={`${ui.itemTitle} mt-3`}>
          {event.name}
        </h2>

        <dl className="mt-3 space-y-2 text-sm text-ink-2 [&_svg]:text-accent">
          <div className="flex items-start gap-2">
            <dt className="sr-only">Venue</dt>
            <MapPinIcon className="mt-0.5 shrink-0 text-muted" />
            <dd className="min-w-0 break-words">
              {event.venue}
              {event.locationLabel ? `, ${event.locationLabel}` : ''}
            </dd>
          </div>
          <div className="flex items-start gap-2">
            <dt className="sr-only">Start time</dt>
            <CalendarIcon className="mt-0.5 shrink-0 text-muted" />
            <dd className="tabular-nums">{formatLocalDateTime(event.startsAt)}</dd>
          </div>
        </dl>

        {typeof event.distanceKm === 'number' ? (
          <p className="mt-3">
            <span className={`${ui.tag} bg-accent-soft text-accent-soft-ink tabular-nums`}>
              {formatDistanceKm(event.distanceKm)}
            </span>
          </p>
        ) : null}
      </div>

      <div className="border-t border-dashed border-rule pt-4 [&_p[id]]:flex-[1_1_9rem] [&_button:only-of-type:enabled]:grow [&_button+button]:ml-auto max-sm:[&_button]:px-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs text-muted">Ticket price</p>
            <p className={`${ui.itemTitle} tabular-nums`}>
              {formatInrFromMinor(event.ticketPriceMinor)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted">Availability</p>
            <p className="text-sm font-semibold text-ink-2 tabular-nums">
              {event.seatsAvailable} of {event.capacity} seats left
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 [&_button]:grow">
          <button
            type="button"
            disabled={isDisabled}
            aria-describedby={disabledReason ? reasonId : undefined}
            onClick={() => onBook(event)}
            className={`${ui.primary} disabled:border-rule disabled:bg-paper-3 disabled:text-muted disabled:opacity-100!`}
          >
            Book tickets
          </button>
          {isPinned && onCheckOnMap ? (
            <button
              type="button"
              onClick={() => onCheckOnMap(event)}
              className={ui.secondary}
            >
              <MapPinIcon className="size-4 text-accent" />
              Check on map
            </button>
          ) : null}
          {disabledReason ? (
            <p id={reasonId} className="text-xs font-semibold text-ink-2">
              {disabledReason}
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
