import { CalendarIcon, CheckCircleIcon, MapPinIcon, TicketIcon } from '../../components/Icons.tsx';
import { TicketDate } from '../../components/TicketDate.tsx';
import { ui } from '../../components/ui.ts';
import { formatLocalDateTime } from '../../lib/datetime.ts';
import { formatInrFromMinor } from '../../lib/money.ts';
import type { AdminBookingItem, BookingItem } from '../../types/api.ts';

type ReceiptProps = {
  copied: boolean;
  onCopy: (id: string) => void;
} & (
  | { view: 'customer'; booking: BookingItem; upcoming: boolean; onCancel: (id: string) => void }
  | { view: 'sales'; booking: AdminBookingItem }
);

function DateStub({ startsAt, active }: { startsAt: string; active: boolean }) {
  return (
    <div className={`relative grid place-items-center overflow-hidden py-5 ${active ? 'bg-ink text-accent-soft' : 'bg-paper-3 text-muted'}`}>
      <svg aria-hidden="true" viewBox="0 0 120 34" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-3 w-full fill-current opacity-80">
        <path d="M0 0v34h120V0l-15 28L90 0 75 28 60 0 45 28 30 0 15 28Z" />
      </svg>
      <div className="pb-4 sm:[&_strong]:text-4xl">
        <TicketDate startsAt={startsAt} />
      </div>
    </div>
  );
}

export function BookingReceipt(props: ReceiptProps) {
  const { booking, copied, onCopy } = props;
  const { event, cancelledAt } = booking;
  const confirmed = booking.status === 'confirmed';
  const sales = props.view === 'sales';

  return (
    <article className={`${ui.card} overflow-hidden wrap-anywhere transition-[border-color,box-shadow,translate,opacity] duration-200 focus-within:border-accent hover:border-accent hover:shadow-sm motion-safe:starting:translate-y-2 motion-safe:starting:opacity-0`}>
      <div className={sales
        ? 'grid items-center gap-3 p-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(9rem,0.55fr)] lg:gap-5'
        : 'grid grid-cols-[4.5rem_minmax(0,1fr)] sm:grid-cols-[7rem_minmax(0,1fr)_minmax(11.5rem,0.35fr)]'}>
        {sales ? (
          <div className="flex min-w-0 items-center gap-3">
            <span aria-hidden="true" className={`grid size-11 shrink-0 place-items-center rounded-full text-lg font-bold uppercase ${confirmed ? 'bg-accent-soft text-accent-soft-ink' : 'bg-paper-3 text-muted'}`}>
              {props.booking.customerEmail.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted">Buyer</p>
              <p className="mt-1 text-base font-semibold tracking-tight">{props.booking.customerEmail}</p>
            </div>
          </div>
        ) : (
          <DateStub startsAt={event.startsAt} active={confirmed && props.upcoming} />
        )}
        <div className={sales ? 'min-w-0' : 'min-w-0 self-center p-4 sm:p-5'}>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`${ui.tag} inline-flex items-center gap-1.5 ${confirmed ? 'bg-accent-soft text-accent-soft-ink' : 'bg-paper-3 text-ink-2'}`}>
              {confirmed && <CheckCircleIcon className="size-3.5" />}
              {confirmed ? 'Confirmed' : 'Cancelled'}
            </span>
            {booking.refundStatus && (
              <span className={`${ui.tag} bg-warning-soft text-warning-soft-ink`}>
                {booking.refundStatus === 'refunded' ? 'Refunded' : 'Refund pending'}
              </span>
            )}
            <span className="font-outlier text-xs text-muted">{event.code}</span>
            {!sales && !props.upcoming && <span className="text-xs text-muted">Past event</span>}
          </div>
          <h2 className={`${ui.itemTitle} mt-2 ${sales ? 'text-lg!' : ''}`}>{event.name}</h2>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-ink-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-accent">
            <div className="flex items-start gap-1.5">
              <MapPinIcon /><span>{event.venue}</span>
            </div>
            <div className="flex items-start gap-1.5">
              <CalendarIcon /><span>{formatLocalDateTime(event.startsAt)}</span>
            </div>
          </div>
        </div>
        <div className={sales
          ? 'border-t border-rule pt-3 lg:border-t-0 lg:pt-0 lg:text-right'
          : 'col-span-full flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-rule px-4 py-3 sm:col-auto sm:flex-col sm:items-end sm:justify-center sm:border-t-0 sm:border-l sm:px-5 sm:text-right'}>
          <div className={sales ? 'flex flex-wrap items-baseline justify-between gap-1 lg:block' : ''}>
            <p className="text-xs text-muted">{confirmed ? 'Booking total' : 'Original total'}</p>
            <p className={`mt-1 text-2xl font-bold tracking-tight tabular-nums ${confirmed ? 'text-ink' : 'text-muted'}`}>
              {formatInrFromMinor(booking.totalPriceMinor)}
            </p>
          </div>
          {!sales && (confirmed && props.upcoming ? (
            <button type="button" onClick={() => props.onCancel(booking.id)} className={`${ui.danger} min-h-10! px-3!`}>
              Cancel booking
            </button>
          ) : (
            <p className="text-xs text-muted">
              {confirmed ? 'Cancellation closed: event has started.' : 'Cancelled — seats restored'}
            </p>
          ))}
        </div>
      </div>
      <dl className="grid grid-cols-2 items-start gap-x-4 gap-y-3 border-t border-dashed border-ink/20 bg-paper-2 px-4 py-4 text-xs tabular-nums sm:grid-cols-[auto_auto_1fr_1fr] sm:gap-x-5 sm:px-5 xl:grid-cols-[auto_auto_1fr_1fr_auto] [&_dt]:mb-1 [&_dt]:text-muted">
        <div>
          <dt>Quantity</dt>
          <dd className="flex items-center gap-1 text-sm font-semibold"><TicketIcon className="size-4 text-accent" />{booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'}</dd>
        </div>
        <div>
          <dt>{sales ? 'Unit price' : 'Booked unit price'}</dt>
          <dd className="text-sm font-semibold">{formatInrFromMinor(booking.unitPriceMinor)}</dd>
        </div>
        <div className={cancelledAt ? '' : 'col-span-2'}>
          <dt>Booked at</dt>
          <dd className="font-semibold">{formatLocalDateTime(booking.bookedAt)}</dd>
        </div>
        {cancelledAt && (
          <div>
            <dt>Cancelled at</dt>
            <dd className="font-semibold">{formatLocalDateTime(cancelledAt)}</dd>
          </div>
        )}
        <div className="col-span-full grid items-center gap-x-4 max-sm:border-t max-sm:border-rule max-sm:pt-3 sm:grid-cols-[1fr_auto] xl:col-auto">
          <dt>Booking reference</dt>
          <dd className="font-outlier text-ink-2">{booking.id}</dd>
          <dd className="sm:col-start-2 sm:row-span-2 sm:row-start-1">
            <button type="button" onClick={() => onCopy(booking.id)} className={`${ui.link} inline-flex min-h-9 items-center gap-1.5`}>
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-4">
                <rect x="7" y="7" width="10" height="11" rx="2" /><path d="M4 13H3V2h10v2" />
              </svg>
              {copied ? 'Copied reference' : 'Copy reference'}
            </button>
          </dd>
        </div>
      </dl>
    </article>
  );
}
