import { ui } from '../../components/ui.ts';
import { TicketDate } from '../../components/TicketDate.tsx';
import { useId } from 'react';
import { CalendarIcon, MapPinIcon } from '../../components/Icons.tsx';
import { formatLocalDateTime, isEventUpcoming } from '../../lib/datetime.ts';
import { formatDistanceKm, hasCoordinates } from '../../lib/geo.ts';
import { formatInrFromMinor } from '../../lib/money.ts';
import type { EventItem } from '../../types/api.ts';
import { EventArt } from './EventArt.tsx';

export interface EventCardProps {
  listView: boolean;
  event: EventItem;
  nowMs: number;
  onBook: (event: EventItem) => void;
  onCheckOnMap?: (event: EventItem) => void;
}

function formatCategoryLabel(category: string): string {
  return category.charAt(0).toUpperCase() + category.slice(1);
}

export function EventCard({ listView, event, nowMs, onBook, onCheckOnMap }: EventCardProps) {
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

  const layout = listView
    ? 'grid grid-cols-[auto_minmax(0,1fr)] gap-4 py-5 sm:grid-cols-[auto_minmax(0,1fr)_18rem] sm:items-center sm:gap-6'
    : `${ui.card} flex flex-col gap-4 focus-within:border-accent hover:border-accent hover:shadow-md`;

  return (
    <article className={`${layout} group/event min-w-0 wrap-anywhere motion-safe:transition-[opacity,translate,border-color,box-shadow] motion-safe:duration-300 motion-safe:starting:translate-y-2 motion-safe:starting:opacity-0`}>
      {listView ? (
        <div className="rounded-control bg-accent-soft py-3 text-accent-soft-ink sm:px-2">
          <TicketDate startsAt={event.startsAt} />
        </div>
      ) : (
        <div className="relative -m-px overflow-hidden rounded-t-card motion-safe:[&>svg]:transition-transform motion-safe:[&>svg]:duration-500 motion-safe:group-hover/event:[&>svg]:scale-105">
          <EventArt category={event.category} />
          <div className="absolute top-3 left-3 rounded-control bg-paper py-2.5 text-center text-ink shadow-sm [&_strong]:text-2xl [&_time]:gap-0.5 [&_time]:text-xs">
            <TicketDate startsAt={event.startsAt} />
          </div>
        </div>
      )}
      <div className={listView ? 'min-w-0' : 'px-4 xl:px-5'}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-accent">{formatCategoryLabel(event.category)}</span>
          <span className="font-outlier text-xs text-muted">{event.code}</span>
          <span className={`${ui.tag} ml-auto ${statusBadgeClass}`}>{statusLabel}</span>
        </div>
        <h2 className={`${ui.itemTitle} mt-2 text-[clamp(1.25rem,1.65vw,1.55rem)]!`}>
          {event.name}
        </h2>
        <dl className="mt-3 space-y-1.5 text-sm text-ink-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-accent">
          <div className="flex items-start gap-2">
            <dt className="sr-only">Start time</dt>
            <CalendarIcon />
            <dd className="tabular-nums">{formatLocalDateTime(event.startsAt)}</dd>
          </div>
          <div className="flex items-start gap-2">
            <dt className="sr-only">Venue</dt>
            <MapPinIcon />
            <dd>
              {event.venue}{event.locationLabel ? `, ${event.locationLabel}` : ''}
              {typeof event.distanceKm === 'number' ? (
                <span className="mt-1 block font-semibold text-accent tabular-nums">
                  {formatDistanceKm(event.distanceKm)}
                </span>
              ) : null}
            </dd>
          </div>
        </dl>
        {disabledReason ? (
          <p id={reasonId} className="mt-2 text-xs font-semibold text-ink-2">{disabledReason}</p>
        ) : null}
      </div>
      <div className={listView
        ? 'col-span-full sm:col-auto sm:border-l sm:border-dashed sm:border-rule sm:pl-5'
        : 'relative mt-auto rounded-b-card border-t border-dashed border-ink/20 bg-paper-2 px-4 py-4 xl:px-5'}>
        <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
          <p className="text-xl font-bold tracking-tight text-ink">
            <span className="sr-only">Ticket price </span>
            <span>{formatInrFromMinor(event.ticketPriceMinor)}</span>
          </p>
          <div className="grid gap-1.5 text-right">
            <p className="text-xs font-semibold text-ink-2">
              {event.seatsAvailable} of {event.capacity} seats left
            </p>
            <progress
              className="h-1.5 w-full overflow-hidden rounded-full bg-paper-3 accent-accent [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:bg-paper-3 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-accent"
              aria-label="Seats available"
              max={Math.max(event.capacity, 1)}
              value={event.seatsAvailable}
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 [&_button]:grow [&_button]:px-2!">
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
            <button type="button" onClick={() => onCheckOnMap(event)} className={ui.secondary}>
              <MapPinIcon className="size-4 text-accent" />
              Check on map
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}
