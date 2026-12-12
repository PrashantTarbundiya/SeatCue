import { useState } from 'react';
import jazzPoster from '../../assets/seatcue-jazz.jpg';
import { TicketDate } from '../../components/TicketDate.tsx';
import { formatLocalDateTime } from '../../lib/datetime.ts';
import { formatInrFromMinor } from '../../lib/money.ts';
import type { EventItem } from '../../types/api.ts';
import { EventArt } from '../events/EventArt.tsx';

const time = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });

function Vinyl() {
  return (
    <div aria-hidden="true" className="absolute top-[1%] -right-[2%] aspect-square w-[56%] rounded-full shadow-lg motion-safe:transition-transform motion-safe:duration-1000 motion-safe:ease-out motion-safe:group-hover:translate-x-[6%] motion-safe:group-focus-visible:translate-x-[6%] motion-safe:starting:-translate-x-[42%]">
      <svg viewBox="0 0 360 360" className="size-full motion-safe:transition-transform motion-safe:duration-[1600ms] motion-safe:ease-out motion-safe:group-hover:rotate-60 motion-safe:group-focus-visible:rotate-60 motion-safe:starting:-rotate-180">
        <circle cx="180" cy="180" r="180" className="fill-ink" />
        <g className="fill-none stroke-accent-soft/25" strokeWidth="0.8">
          {Array.from({ length: 30 }, (_, index) => (
            <circle key={index} cx="180" cy="180" r={68 + index * 3.7} />
          ))}
        </g>
        <g className="fill-paper/10">
          <path d="M180 180 296 49A175 175 0 0 1 347 128Z" />
          <path d="M180 180 64 311A175 175 0 0 1 13 232Z" />
        </g>
        <path className="fill-paper/15" d="M180 180 340 110A175 175 0 0 1 347 128Z" />
        <circle cx="180" cy="180" r="62" className="fill-warning-soft" />
        <path d="M118 180a62 62 0 0 1 124 0Z" className="fill-accent" />
        <circle cx="180" cy="180" r="53" className="fill-none stroke-ink" />
        <circle cx="180" cy="180" r="8" className="fill-ink" />
      </svg>
    </div>
  );
}

function Sleeve({ event }: { event?: EventItem }) {
  const city = event?.locationLabel?.split(',').at(-1)?.trim();
  return (
    <div className="relative w-[76%] -rotate-[4deg] rounded-control bg-ink shadow-card motion-safe:transition-[rotate,translate] motion-safe:duration-700 motion-safe:ease-out motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:-rotate-2 motion-safe:group-focus-visible:-rotate-2 motion-safe:starting:translate-y-5 motion-safe:starting:rotate-2">
      <div className="aspect-[2/1] overflow-hidden rounded-t-control bg-ink [&>svg]:h-full!">
        {!event || event.category === 'concert' ? (
          <img src={jazzPoster} alt="" width="1796" height="876" fetchPriority="high" className="size-full object-cover" />
        ) : (
          <EventArt category={event.category} />
        )}
      </div>
      <div className="relative grid min-h-[6.7rem] grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-b-control border-t border-dashed border-paper/40 px-3 py-2 text-paper before:absolute before:-top-2 before:-left-2 before:size-4 before:rounded-full before:bg-accent-soft after:absolute after:-top-2 after:-right-2 after:size-4 after:rounded-full after:bg-accent-soft min-[60rem]:min-h-[7.25rem] min-[60rem]:gap-4 min-[60rem]:px-5 min-[60rem]:py-3">
        {event ? (
          <>
            <div className="border-r border-dashed border-paper/40 pr-2 text-accent-soft min-[60rem]:pr-4 [&_time]:min-w-0 [&_time]:gap-0 [&_time]:text-[0.65rem] min-[60rem]:[&_time]:text-xs [&_strong]:text-xl min-[60rem]:[&_strong]:text-2xl">
              <TicketDate startsAt={event.startsAt} />
            </div>
            <div className="min-w-0 space-y-1 wrap-anywhere">
              <strong className="line-clamp-3 text-sm leading-tight tracking-tight min-[60rem]:line-clamp-2 min-[60rem]:text-[clamp(1rem,1.45vw,1.25rem)]">
                {event.name} in {city || event.venue}
              </strong>
              <div className="grid items-baseline gap-x-2 gap-y-0.5 text-[0.7rem] min-[60rem]:grid-cols-[minmax(0,1fr)_auto] min-[60rem]:text-sm">
                <span className="flex min-w-0 text-paper-3">
                  {city && <span className="truncate">{event.venue}</span>}
                  <span className="shrink-0">{city && ', '}{time.format(new Date(event.startsAt))}</span>
                </span>
                <span className="font-bold text-accent-soft tabular-nums">{formatInrFromMinor(event.ticketPriceMinor)}</span>
              </div>
            </div>
          </>
        ) : (
          <span aria-hidden="true" className="col-span-full text-center text-2xl font-bold tracking-tight text-accent-soft">SeatCue</span>
        )}
      </div>
    </div>
  );
}

export function FeaturedTicket({ events }: { events: EventItem[] }) {
  const [choice, setChoice] = useState<string | null>(null);
  const index = Math.max(0, events.findIndex((event) => event.id === choice));
  const event = events[index];
  const artwork = (
    <div key={event?.id ?? 'poster'} className="relative pb-[3%] motion-safe:transition-opacity motion-safe:duration-300 motion-safe:starting:opacity-0">
      <Vinyl />
      <Sleeve event={event} />
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[38rem] min-w-0 px-[2%] pt-[3%] lg:max-w-none" role="group" aria-label="Featured events">
      <div aria-live="polite" aria-atomic="true">
        {event ? (
          <a
            href={`#show-${event.id}`}
            aria-label={`View ${event.name}, ${event.venue}, ${formatLocalDateTime(event.startsAt)}, ${formatInrFromMinor(event.ticketPriceMinor)}`}
            className="group block rounded-control no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
          >
            {artwork}
          </a>
        ) : artwork}
      </div>
      {events.length > 1 && (
        <div className="mt-4 grid grid-cols-[auto_auto_auto] items-center justify-center gap-4 sm:mt-5">
          {[-1, 1].map((direction) => (
            <button
              key={direction}
              type="button"
              aria-label={direction < 0 ? 'Previous featured event' : 'Next featured event'}
              onClick={() => setChoice(events[(index + direction + events.length) % events.length]!.id)}
              className="grid size-11 cursor-pointer place-items-center rounded-full border border-ink/40 text-ink transition-colors hover:bg-ink hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-safe:active:scale-95"
            >
              <svg className={direction < 0 ? 'rotate-180' : ''} width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <path d="M2 10h15m-6-6 6 6-6 6" />
              </svg>
            </button>
          ))}
          <span className="col-start-2 row-start-1 font-outlier text-sm font-semibold tabular-nums">
            {String(index + 1).padStart(2, '0')} / {String(events.length).padStart(2, '0')}
          </span>
        </div>
      )}
    </div>
  );
}
