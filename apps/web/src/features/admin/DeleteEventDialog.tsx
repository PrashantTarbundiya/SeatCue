import { useEffect, useRef, useState } from 'react';
import { ApiError, UnknownOutcomeError } from '../../api/client.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { AlertIcon } from '../../components/Icons.tsx';
import { formatLocalDateTime } from '../../lib/datetime.ts';
import type { EventItem } from '../../types/api.ts';

export interface DeleteEventDialogProps {
  event: EventItem | null;
  onClose: () => void;
  onDeleted: (eventId: string, eventName: string) => void;
}

export function DeleteEventDialog({ event, onClose, onDeleted }: DeleteEventDialogProps) {
  const { api, announce, setCachedEvents } = useAuth();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasConflict, setHasConflict] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightRef = useRef(false);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const lastIdRef = useRef<string | null>(null);

  useEffect(() => {
    const nextId = event?.id ?? null;
    if (nextId !== lastIdRef.current) {
      lastIdRef.current = nextId;
      setErrorMsg(null);
      setHasConflict(false);
      setIsSubmitting(false);
      inFlightRef.current = false;
    }
  }, [event?.id]);

  const handleConfirm = async () => {
    if (!event || inFlightRef.current || hasConflict) {
      return;
    }

    setErrorMsg(null);
    inFlightRef.current = true;
    setIsSubmitting(true);

    try {
      await api.deleteEvent(event.id);
      setCachedEvents(null);
      announce(`Deleted event ${event.name}.`);
      onDeleted(event.id, event.name);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'EVENT_HAS_BOOKINGS') {
          setHasConflict(true);
        }
        setErrorMsg(err.message);
      } else if (err instanceof UnknownOutcomeError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Unable to delete event right now. Please try again.');
      }
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={Boolean(event)}
      onClose={onClose}
      preventClose={isSubmitting}
      initialFocusRef={confirmRef}
      title={event ? `Delete ${event.name}` : 'Delete event'}
      description={
        event
          ? `${event.code} · ${event.venue} · ${formatLocalDateTime(event.startsAt)}`
          : undefined
      }
    >
      {event ? (
        <div className="space-y-4">
          <p className="text-sm leading-6 text-stone-700">
            Are you sure you want to permanently delete{' '}
            <span className="font-medium text-stone-900">{event.name}</span> ({event.code})?
            Events with any confirmed or cancelled booking history cannot be deleted.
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
              Cancel
            </button>
            <button
              ref={confirmRef}
              type="button"
              disabled={isSubmitting || hasConflict}
              onClick={() => void handleConfirm()}
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              {isSubmitting ? 'Deleting...' : 'Confirm delete'}
            </button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
