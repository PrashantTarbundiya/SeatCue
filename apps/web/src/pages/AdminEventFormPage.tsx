import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { AlertIcon } from '../components/Icons.tsx';
import { EventForm } from '../features/admin/EventForm.tsx';
import type { ParsedEventPayload } from '../lib/validation.ts';
import type { EventItem } from '../types/api.ts';

interface EditLocationState {
  event?: EventItem;
}

export function AdminEventFormPage({ mode }: { mode: 'create' | 'edit' }) {
  const { api, announce, setCachedEvents } = useAuth();
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const stateEvent = (location.state as EditLocationState | null)?.event;
  const matchedStateEvent =
    mode === 'edit' && stateEvent && stateEvent.id === id ? stateEvent : undefined;

  const [targetEvent, setTargetEvent] = useState<EventItem | undefined>(matchedStateEvent);
  const [isLoading, setIsLoading] = useState(mode === 'edit' && !matchedStateEvent);
  const [unavailableError, setUnavailableError] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== 'edit') {
      return;
    }

    if (matchedStateEvent) {
      setTargetEvent(matchedStateEvent);
      setIsLoading(false);
      setUnavailableError(null);
      return;
    }

    if (!id) {
      setIsLoading(false);
      setUnavailableError('Missing event identifier.');
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setUnavailableError(null);

    api
      .listEvents({ signal: controller.signal })
      .then((events) => {
        if (controller.signal.aborted) return;
        const found = events.find((e) => e.id === id);
        if (!found) {
          setUnavailableError(
            'This event is unavailable in the upcoming catalogue. It may have started or been deleted.'
          );
        } else {
          setTargetEvent(found);
        }
      })
      .catch((err) => {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        if (err instanceof ApiError || err instanceof UnknownOutcomeError) {
          setUnavailableError(err.message);
        } else {
          setUnavailableError('Unable to load this event for editing.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [api, id, matchedStateEvent, mode]);

  const handleSubmitPayload = async (payload: ParsedEventPayload) => {
    if (mode === 'create') {
      const created = await api.createEvent({
        code: payload.code,
        name: payload.name,
        venue: payload.venue,
        category: payload.category,
        startsAt: payload.startsAt,
        ticketPriceMinor: payload.ticketPriceMinor,
        capacity: payload.capacity ?? 0
      });
      setCachedEvents(null);
      announce(`Created event ${created.name}.`);
      navigate('/admin/events', {
        replace: true,
        state: { notice: `Created event ${created.name} (${created.code}).` }
      });
      return;
    }

    if (!id) {
      return;
    }

    const updated = await api.updateEvent(id, {
      code: payload.code,
      name: payload.name,
      venue: payload.venue,
      category: payload.category,
      startsAt: payload.startsAt,
      ticketPriceMinor: payload.ticketPriceMinor
    });
    setCachedEvents(null);
    announce(`Saved changes to ${updated.name}.`);
    navigate('/admin/events', {
      replace: true,
      state: { notice: `Updated event ${updated.name} (${updated.code}).` }
    });
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link
          to="/admin/events"
          className="text-sm font-medium text-stone-600 underline underline-offset-4 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
        >
          Back to Manage events
        </Link>
        <h1 className="mt-2 text-2xl font-medium tracking-tight text-stone-900 sm:text-3xl">
          {mode === 'create' ? 'Create event' : 'Edit event'}
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          {mode === 'create'
            ? 'Set event identity, start schedule, INR ticket price, and initial seat capacity.'
            : 'Update editable event details. Capacity and seat availability remain managed separately.'}
        </p>
      </div>

      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs sm:p-8">
        {isLoading ? (
          <p role="status" className="text-sm text-stone-600">
            Loading event details...
          </p>
        ) : mode === 'edit' && unavailableError ? (
          <div className="space-y-4">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-900"
            >
              <AlertIcon className="mt-0.5 shrink-0 text-red-700" />
              <span>{unavailableError}</span>
            </div>
            <Link
              to="/admin/events"
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              Return to Manage events
            </Link>
          </div>
        ) : mode === 'edit' && !targetEvent ? (
          <p className="text-sm text-stone-600">Event unavailable.</p>
        ) : (
          <EventForm
            mode={mode}
            initialEvent={mode === 'edit' ? targetEvent : undefined}
            onSubmitPayload={handleSubmitPayload}
          />
        )}
      </section>
    </div>
  );
}
