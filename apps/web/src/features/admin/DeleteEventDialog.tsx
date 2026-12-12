import { ui } from '../../components/ui.ts';
import { useEffect, useRef, useState } from 'react';
import { ApiError, UnknownOutcomeError } from '../../api/client.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { FeedbackBanner } from '../../components/FeedbackBanner.tsx';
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
          ? `Event ${event.code} at ${event.venue}, ${formatLocalDateTime(event.startsAt)}`
          : undefined
      }
    >
      {event ? (
        <div className="space-y-4">
          <p className="rounded-control bg-error-soft p-4 text-sm leading-6 text-error-soft-ink">
            Are you sure you want to permanently delete{' '}
            <span className="font-semibold text-ink">{event.name}</span> ({event.code})?
          </p>
          <p className="text-sm leading-6 text-ink-2">
            Events with any confirmed or cancelled booking history cannot be deleted.
          </p>

          {errorMsg ? (
            <FeedbackBanner variant="error">
              <span>{errorMsg}</span>
            </FeedbackBanner>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className={ui.secondary}
            >
              Cancel
            </button>
            <button
              ref={confirmRef}
              type="button"
              disabled={isSubmitting || hasConflict}
              onClick={() => void handleConfirm()}
              className={`${ui.destructive} disabled:border-rule disabled:bg-paper-3 disabled:text-muted disabled:opacity-100!`}
            >
              {isSubmitting ? 'Deleting…' : 'Confirm delete'}
            </button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
