import { useEffect, useRef, useState } from 'react';
import { ApiError, UnknownOutcomeError } from '../../api/client.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { AlertIcon } from '../../components/Icons.tsx';
import { formatLocalDateTime } from '../../lib/datetime.ts';
import { formatInrFromMinor } from '../../lib/money.ts';
import type { BookingItem, CancelBookingResponse } from '../../types/api.ts';

export interface CancelBookingDialogProps {
  booking: BookingItem | null;
  onClose: () => void;
  onCancelled: (response: CancelBookingResponse) => void;
  onRefreshBookings: () => Promise<void> | void;
}

export function CancelBookingDialog({
  booking,
  onClose,
  onCancelled,
  onRefreshBookings
}: CancelBookingDialogProps) {
  const { api, announce, setCachedEvents } = useAuth();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isTerminalConflict, setIsTerminalConflict] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightRef = useRef(false);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const lastIdRef = useRef<string | null>(null);

  useEffect(() => {
    const nextId = booking?.id ?? null;
    if (nextId !== lastIdRef.current) {
      lastIdRef.current = nextId;
      setErrorMsg(null);
      setIsTerminalConflict(false);
      setIsSubmitting(false);
      inFlightRef.current = false;
    }
  }, [booking?.id]);

  const handleConfirm = async () => {
    if (!booking || inFlightRef.current || isTerminalConflict) {
      return;
    }

    setErrorMsg(null);
    inFlightRef.current = true;
    setIsSubmitting(true);

    try {
      const response = await api.cancelBooking(booking.id);
      setCachedEvents(null);
      announce(
        `Cancelled booking for ${booking.event.name}. Restored ${booking.tickets} ${booking.tickets === 1 ? 'seat' : 'seats'}.`
      );
      onCancelled(response);
      void onRefreshBookings();
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        if (
          err.code === 'BOOKING_ALREADY_CANCELLED' ||
          err.code === 'EVENT_STARTED' ||
          err.code === 'BOOKING_NOT_FOUND'
        ) {
          setIsTerminalConflict(true);
          setErrorMsg(err.message);
          void onRefreshBookings();
        } else {
          setErrorMsg(err.message);
        }
      } else if (err instanceof UnknownOutcomeError) {
        setErrorMsg(
          'Unable to confirm whether cancellation succeeded. Refresh your bookings list before retrying.'
        );
      } else {
        setErrorMsg('Unable to cancel booking right now. Please refresh and check your booking status.');
      }
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={Boolean(booking)}
      onClose={onClose}
      preventClose={isSubmitting}
      initialFocusRef={confirmRef}
      title={booking ? `Cancel booking for ${booking.event.name}` : 'Cancel booking'}
      description={
        booking
          ? `${booking.event.code} · ${formatLocalDateTime(booking.event.startsAt)}`
          : undefined
      }
    >
      {booking ? (
        <div className="space-y-4">
          <p className="text-sm leading-6 text-stone-700">
            Cancelling restores all{' '}
            <span className="font-medium text-stone-900 tabular-nums">
              {booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'}
            </span>{' '}
            (saved total{' '}
            <span className="font-medium text-stone-900 tabular-nums">
              {formatInrFromMinor(booking.totalPriceMinor)}
            </span>
            ) back to event availability. This action cannot be undone.
          </p>

          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-900"
            >
              <AlertIcon className="mt-0.5 shrink-0 text-red-700" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              {isTerminalConflict ? 'Close' : 'Keep booking'}
            </button>
            <button
              ref={confirmRef}
              type="button"
              disabled={isSubmitting || isTerminalConflict}
              onClick={() => void handleConfirm()}
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              {isSubmitting ? 'Cancelling...' : 'Confirm cancellation'}
            </button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
