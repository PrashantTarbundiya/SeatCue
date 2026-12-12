import { StrictMode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../../auth/AuthContext.tsx';
import { Layout } from '../../components/Layout.tsx';
import { AdminEventsPage } from '../AdminEventsPage.tsx';
import { AdminEventFormPage } from '../AdminEventFormPage.tsx';
import type { EventItem, User } from '../../types/api.ts';

const adminUser: User = { id: 'a-1', email: 'admin@seatcue.local', role: 'admin' };

function makeEvent(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    code: 'MQ-01',
    name: 'Midnight Quartet',
    venue: 'Harbour Hall',
    category: 'concert',
    startsAt: '2099-12-20T14:00:00.000Z',
    ticketPriceMinor: 75000,
    capacity: 10,
    seatsAvailable: 6,
    ...overrides
  };
}

function renderAdminApp(
  initialEntry: string | { pathname: string; state?: unknown },
  fetchFn: typeof fetch,
  strict = false
) {
  const tree = (
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthProvider
        initialSession={{ user: adminUser, accessToken: 'tok-admin' }}
        fetchFn={fetchFn}
      >
        <Layout>
          <Routes>
            <Route path="/admin/events" element={<AdminEventsPage />} />
            <Route path="/admin/events/new" element={<AdminEventFormPage mode="create" />} />
            <Route path="/admin/events/:id/edit" element={<AdminEventFormPage mode="edit" />} />
          </Routes>
        </Layout>
      </AuthProvider>
    </MemoryRouter>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

describe('Admin events catalogue, create, edit, add-seats and delete flows (U07, U08)', () => {
  it('prioritises events with the fewest available seats without changing the catalogue', async () => {
    const user = userEvent.setup();
    const events = [
      makeEvent(),
      makeEvent({ id: 'last', code: 'LAST', seatsAvailable: 1, startsAt: '2099-12-21T14:00:00Z' })
    ];
    renderAdminApp('/admin/events', async () => Response.json({ events }));
    const sort = await screen.findByRole('combobox', { name: 'Sort events' });
    await user.selectOptions(sort, 'Fewest seats left');
    expect(screen.getAllByRole('article')[0]).toHaveTextContent('LAST');
    await user.selectOptions(sort, 'Soonest first');
    expect(screen.getAllByRole('article')[0]).toHaveTextContent('MQ-01');
  });

  it('filters inventory by venue and sold-out status without changing totals', async () => {
    const user = userEvent.setup();
    const events = [
      makeEvent(),
      makeEvent({ id: 'full', name: 'Jazz Night', code: 'JN-2', venue: 'City Hall', seatsAvailable: 0 })
    ];
    renderAdminApp('/admin/events', async () => Response.json({ events }));
    const field = await screen.findByRole('searchbox', { name: 'Search events' });
    await user.type(field, 'harbour');
    expect(screen.getByRole('article')).toHaveTextContent('MQ-01');
    await user.click(screen.getByRole('button', { name: 'Sold out only' }));
    expect(screen.getByText('No matching events')).toBeVisible();
    await user.clear(field);
    expect(screen.getByRole('article')).toHaveTextContent('JN-2');
    expect(screen.getByLabelText('Inventory overview')).toHaveTextContent('14');
  });

  it('loads edit form via GET /events on direct visit, omits capacity on PUT, and maps EVENT_START_LOCKED and EVENT_CODE_EXISTS while preserving form values (U07)', async () => {
    const user = userEvent.setup();
    const evt = makeEvent();
    const putBodies: unknown[] = [];

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url.endsWith('/events') && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(JSON.stringify({ events: [evt] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      if (url.endsWith(`/events/${evt.id}`) && init?.method === 'PUT') {
        putBodies.push(JSON.parse(String(init.body)));
        if (putBodies.length === 1) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: 'EVENT_START_LOCKED',
                  message: 'Start time cannot be modified once bookings exist.'
                }
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } }
            )
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                code: 'EVENT_CODE_EXISTS',
                message: 'An event with this code already exists.'
              }
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    renderAdminApp(`/admin/events/${evt.id}/edit`, fetchMock);

    await waitFor(() => {
      expect(screen.getByDisplayValue('MQ-01')).toBeInTheDocument();
    });

    expect(screen.getByText(/capacity:\s*10/i)).toBeInTheDocument();
    expect(screen.getByText(/available:\s*6/i)).toBeInTheDocument();

    const nameInput = screen.getByLabelText(/event name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Updated Quartet');
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/bookings exist/i);
    });
    expect(nameInput).toHaveValue('Updated Quartet');
    expect(screen.getByLabelText(/start date and time/i)).toHaveAttribute('aria-invalid', 'true');

    expect(putBodies[0]).not.toHaveProperty('capacity');
    expect(putBodies[0]).not.toHaveProperty('seatsAvailable');
    expect(Object.keys(putBodies[0] as Record<string, unknown>).sort()).toEqual([
      'category',
      'code',
      'name',
      'startsAt',
      'ticketPriceMinor',
      'venue'
    ]);

    const codeInput = screen.getByLabelText(/event code/i);
    await user.clear(codeInput);
    await user.type(codeInput, 'DUP-01');
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(codeInput).toHaveAttribute('aria-invalid', 'true');
    });
    expect(codeInput).toHaveValue('DUP-01');
  });

  it('adds seats with positive integer validation and handles CAPACITY_LIMIT, and keeps event visible on EVENT_HAS_BOOKINGS delete conflict (U08)', async () => {
    const user = userEvent.setup();
    const evt = makeEvent({ capacity: 10, seatsAvailable: 6 });

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url.endsWith('/events') && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(JSON.stringify({ events: [evt] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      if (url.endsWith(`/events/${evt.id}/add-seats`)) {
        const body = JSON.parse(String(init?.body)) as { seats: number };
        if (body.seats > 100) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: { code: 'CAPACITY_LIMIT', message: 'Resulting capacity exceeds limit.' }
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } }
            )
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              event: { ...evt, capacity: 15, seatsAvailable: 11 }
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (url.endsWith(`/events/${evt.id}`) && init?.method === 'DELETE') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                code: 'EVENT_HAS_BOOKINGS',
                message: 'Cannot delete an event with booking history.'
              }
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    renderAdminApp('/admin/events', fetchMock);

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    // Add seats -> CAPACITY_LIMIT then success
    await user.click(screen.getByRole('button', { name: /add seats/i }));
    const addDialog = screen.getByRole('dialog');
    expect(within(addDialog).getByText(/current capacity:\s*10/i)).toBeInTheDocument();

    const seatsInput = within(addDialog).getByLabelText(/seats to add/i);
    await user.clear(seatsInput);
    await user.type(seatsInput, '500');
    await user.click(within(addDialog).getByRole('button', { name: /confirm add seats/i }));

    await waitFor(() => {
      expect(within(addDialog).getByRole('alert')).toHaveTextContent(/exceeds limit/i);
    });

    await user.clear(seatsInput);
    await user.type(seatsInput, '5');
    await user.click(within(addDialog).getByRole('button', { name: /confirm add seats/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByText(/11 \/ 15 seats/i)).toBeInTheDocument();

    // Delete -> EVENT_HAS_BOOKINGS keeps event visible with conflict message
    await user.click(screen.getByRole('button', { name: /delete/i }));
    const deleteDialog = screen.getByRole('dialog');
    expect(
      within(deleteDialog).getByRole('heading', { name: /delete midnight quartet/i })
    ).toBeInTheDocument();
    await user.click(within(deleteDialog).getByRole('button', { name: /confirm delete/i }));

    await waitFor(() => {
      expect(within(deleteDialog).getByRole('alert')).toHaveTextContent(/booking history/i);
    });
    await user.click(within(deleteDialog).getByRole('button', { name: /cancel/i }));
    expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
  });

  it('creates an event with 0 capacity and 0 price', async () => {
    const user = userEvent.setup();
    const createdEvent = makeEvent({
      id: '00000000-0000-4000-8000-000000000099',
      code: 'FREE-01',
      name: 'Open Rehearsal',
      venue: 'Chamber Room',
      category: 'other',
      ticketPriceMinor: 0,
      capacity: 0,
      seatsAvailable: 0
    });

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url.endsWith('/events') && init?.method === 'POST') {
        return Promise.resolve(
          new Response(JSON.stringify({ event: createdEvent }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      if (url.endsWith('/events')) {
        return Promise.resolve(
          new Response(JSON.stringify({ events: [createdEvent] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    renderAdminApp('/admin/events/new', fetchMock);

    await user.type(screen.getByLabelText(/event code/i), 'free-01');
    await user.selectOptions(screen.getByLabelText(/category/i), 'other');
    await user.type(screen.getByLabelText(/event name/i), 'Open Rehearsal');
    await user.type(screen.getByLabelText(/venue/i), 'Chamber Room');
    await user.type(screen.getByLabelText(/start date and time/i), '2099-12-25T18:00');
    await user.type(screen.getByLabelText(/ticket price/i), '0');
    await user.type(screen.getByLabelText(/starting capacity/i), '0');
    await user.click(screen.getByRole('button', { name: /create event/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /manage events/i })).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByText('Open Rehearsal')).toBeInTheDocument();
    });
  });

  it('shows unavailable state when edit event ID is not in catalogue', async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(JSON.stringify({ events: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
    );

    renderAdminApp('/admin/events/00000000-0000-4000-8000-000000000404/edit', fetchMock);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/unavailable/i);
    });
  });

  it('preserves exact sub-minute startsAt instant when admin updates price without touching date/time', async () => {
    const user = userEvent.setup();
    const preciseStartsAt = '2099-12-20T14:00:37.456Z';
    const evt = makeEvent({ startsAt: preciseStartsAt, ticketPriceMinor: 75000 });
    let capturedPutBody: Record<string, unknown> | null = null;

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url.endsWith('/events') && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(JSON.stringify({ events: [evt] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      if (url.endsWith(`/events/${evt.id}`) && init?.method === 'PUT') {
        capturedPutBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return Promise.resolve(
          new Response(JSON.stringify({ event: { ...evt, ticketPriceMinor: 90000 } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    renderAdminApp(`/admin/events/${evt.id}/edit`, fetchMock);

    await waitFor(() => {
      expect(screen.getByDisplayValue('750')).toBeInTheDocument();
    });

    const priceInput = screen.getByLabelText(/ticket price/i);
    await user.clear(priceInput);
    await user.type(priceInput, '900');
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(capturedPutBody).not.toBeNull();
    });
    expect(Date.parse(String(capturedPutBody!.startsAt))).toBe(Date.parse(preciseStartsAt));
    expect(capturedPutBody!.ticketPriceMinor).toBe(90000);
  });

  it('updates cached events on add-seats and delete without triggering React cross-component setState warnings', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const user = userEvent.setup();
      const evt = makeEvent({ capacity: 10, seatsAvailable: 6 });

      const fetchMock = vi.fn<typeof fetch>((input, init) => {
        const url = String(input);
        if (url.endsWith('/events') && (!init?.method || init.method === 'GET')) {
          return Promise.resolve(
            new Response(JSON.stringify({ events: [evt] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' }
            })
          );
        }
        if (url.endsWith(`/events/${evt.id}/add-seats`)) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ event: { ...evt, capacity: 15, seatsAvailable: 11 } }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
          );
        }
        if (url.endsWith(`/events/${evt.id}`) && init?.method === 'DELETE') {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.reject(new Error(`Unexpected request: ${url}`));
      });

      renderAdminApp('/admin/events', fetchMock, true);
      await waitFor(() => {
        expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /add seats/i }));
      const addDialog = screen.getByRole('dialog');
      await user.click(within(addDialog).getByRole('button', { name: /confirm add seats/i }));
      await waitFor(() => {
        expect(screen.getByText(/11 \/ 15 seats/i)).toBeInTheDocument();
      });

      await user.click(screen.getByRole('button', { name: /delete/i }));
      const deleteDialog = screen.getByRole('dialog');
      await user.click(within(deleteDialog).getByRole('button', { name: /confirm delete/i }));
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent(/deleted event midnight quartet/i);
      });

      const crossUpdateErrors = errorSpy.mock.calls.filter((args) =>
        args.some((arg) => typeof arg === 'string' && arg.includes('Cannot update a component'))
      );
      expect(crossUpdateErrors).toEqual([]);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('rejects non-numeric capacity badInput on EventForm create mode and allows recovery', async () => {
    const user = userEvent.setup();
    const createdEvent = makeEvent({ id: '00000000-0000-4000-8000-000000000105', capacity: 10, seatsAvailable: 10 });

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url.endsWith('/events') && init?.method === 'POST') {
        return Promise.resolve(
          new Response(JSON.stringify({ event: createdEvent }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      if (url.endsWith('/events')) {
        return Promise.resolve(
          new Response(JSON.stringify({ events: [createdEvent] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    renderAdminApp('/admin/events/new', fetchMock);

    await user.type(screen.getByLabelText(/event code/i), 'CAP-01');
    await user.type(screen.getByLabelText(/event name/i), 'Bad Input Check');
    await user.type(screen.getByLabelText(/venue/i), 'Main Hall');
    await user.type(screen.getByLabelText(/start date and time/i), '2099-12-25T18:00');
    await user.type(screen.getByLabelText(/ticket price/i), '500');

    const capacityInput = screen.getByLabelText(/starting capacity/i) as HTMLInputElement;
    await user.type(capacityInput, '1');
    const baseValidity = capacityInput.validity;
    Object.defineProperty(capacityInput, 'validity', {
      configurable: true,
      get: () => ({ ...baseValidity, badInput: true })
    });
    fireEvent.change(capacityInput, { target: { value: '' } });

    await user.click(screen.getByRole('button', { name: /create event/i }));
    expect(screen.getByText('Starting capacity must be a whole number.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    Object.defineProperty(capacityInput, 'validity', {
      configurable: true,
      get: () => ({ ...baseValidity, badInput: false })
    });
    fireEvent.change(capacityInput, { target: { value: '10' } });

    await user.click(screen.getByRole('button', { name: /create event/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /manage events/i })).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalled();
  });

  it('shows proactive start-lock advisory on edit when tickets are booked without disabling startsAtLocal', async () => {
    const bookedEvent = makeEvent({ capacity: 10, seatsAvailable: 6 });
    const unbookedEvent = makeEvent({
      id: '00000000-0000-4000-8000-000000000002',
      code: 'UNB-01',
      capacity: 10,
      seatsAvailable: 10
    });

    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(JSON.stringify({ events: [bookedEvent, unbookedEvent] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
    );

    renderAdminApp(`/admin/events/${bookedEvent.id}/edit`, fetchMock);

    await waitFor(() => {
      expect(screen.getByDisplayValue('MQ-01')).toBeInTheDocument();
    });

    expect(screen.getByText(/start date and time are locked.*4 tickets/i)).toBeInTheDocument();
    const startsAtInput = screen.getByLabelText(/start date and time/i);
    expect(startsAtInput).toBeEnabled();
    expect(startsAtInput).not.toHaveAttribute('readonly');

    renderAdminApp(`/admin/events/${unbookedEvent.id}/edit`, fetchMock);
    await waitFor(() => {
      expect(screen.getByDisplayValue('UNB-01')).toBeInTheDocument();
    });
    expect(screen.queryByText(/start date and time are locked/i)).toBeInTheDocument();
    // Ensure advisory for unbooked event is absent in the second render container
    expect(screen.getAllByText(/start date and time are locked/i)).toHaveLength(1);
  });

  it('focuses first invalid field on EventForm client validation error', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>();

    renderAdminApp('/admin/events/new', fetchMock);

    await user.click(screen.getByRole('button', { name: /create event/i }));
    expect(screen.getByLabelText(/event code/i)).toHaveFocus();

    await user.type(screen.getByLabelText(/event code/i), 'FOC-01');
    await user.click(screen.getByRole('button', { name: /create event/i }));
    expect(screen.getByLabelText(/event name/i)).toHaveFocus();
  });

  it('shows refreshing status when reloading AdminEventsPage and allows dismissing statusNotice', async () => {
    const user = userEvent.setup();
    const evt = makeEvent();
    let listCall = 0;
    let resolveSecondList!: (res: Response) => void;

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/events')) {
        listCall += 1;
        if (listCall === 1) {
          return Promise.resolve(
            new Response(JSON.stringify({ events: [evt] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' }
            })
          );
        }
        return new Promise<Response>((resolve) => {
          resolveSecondList = resolve;
        });
      }
      if (url.endsWith(`/events/${evt.id}/add-seats`)) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: { code: 'EVENT_STARTED', message: 'Event has already started.' }
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.reject(new Error(`Unexpected url: ${url}`));
    });

    renderAdminApp(
      { pathname: '/admin/events', state: { notice: 'Created event Midnight Quartet (MQ-01).' } },
      fetchMock
    );

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    expect(screen.getByText('Created event Midnight Quartet (MQ-01).')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByText('Created event Midnight Quartet (MQ-01).')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /add seats/i }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /confirm add seats/i }));

    await waitFor(() => {
      expect(screen.getByText(/refreshing upcoming catalogue/i)).toBeInTheDocument();
    });

    resolveSecondList(
      new Response(JSON.stringify({ events: [evt] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    await waitFor(() => {
      expect(screen.queryByText(/refreshing upcoming catalogue/i)).not.toBeInTheDocument();
    });
  });

  it('preserves route statusNotice across React StrictMode mount effects and clears it only on explicit dismiss or retry', async () => {
    const user = userEvent.setup();
    const evt = makeEvent();
    let failFirstLoad = false;

    const fetchMock = vi.fn<typeof fetch>(() => {
      if (failFirstLoad) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Temporary outage.' } }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ events: [evt] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );
    });

    const firstRender = renderAdminApp(
      { pathname: '/admin/events', state: { notice: 'Created event Midnight Quartet (MQ-001).' } },
      fetchMock,
      true
    );

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Created event Midnight Quartet (MQ-001).')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByText('Created event Midnight Quartet (MQ-001).')).not.toBeInTheDocument();
    firstRender.unmount();

    failFirstLoad = true;
    renderAdminApp(
      { pathname: '/admin/events', state: { notice: 'Updated event Midnight Quartet (MQ-001).' } },
      fetchMock,
      true
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/temporary outage/i);
    });
    expect(screen.getByText('Updated event Midnight Quartet (MQ-001).')).toBeInTheDocument();

    failFirstLoad = false;
    await user.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });
    expect(screen.queryByText('Updated event Midnight Quartet (MQ-001).')).not.toBeInTheDocument();
  });

  it('pins optional venue coordinates via inputs/city preset/Clear pin and sends them on create and edit', async () => {
    const user = userEvent.setup();
    const capturedPosts: Array<Record<string, unknown>> = [];
    const capturedPuts: Array<Record<string, unknown>> = [];

    const existingPinned = makeEvent({
      id: '00000000-0000-4000-8000-000000000777',
      code: 'PIN-01',
      name: 'Pinned Show',
      latitude: 18.922,
      longitude: 72.8347,
      locationLabel: 'Colaba Waterfront, Mumbai'
    });

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url.endsWith('/events') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        capturedPosts.push(body);
        return Promise.resolve(
          new Response(JSON.stringify({ event: { ...existingPinned, ...body } }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      if (url.endsWith(`/events/${existingPinned.id}`) && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        capturedPuts.push(body);
        return Promise.resolve(
          new Response(JSON.stringify({ event: { ...existingPinned, ...body } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ events: [existingPinned] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );
    });

    renderAdminApp('/admin/events/new', fetchMock);

    await user.type(screen.getByLabelText(/event code/i), 'GEO-01');
    await user.type(screen.getByLabelText(/event name/i), 'Coastal Jazz');
    await user.type(screen.getByLabelText(/venue/i), 'Harbour Hall');
    await user.type(screen.getByLabelText(/start date and time/i), '2099-12-25T18:00');
    await user.type(screen.getByLabelText(/ticket price/i), '750');
    await user.type(screen.getByLabelText(/starting capacity/i), '25');

    // Selecting Mumbai preset populates coordinates and location label
    await user.click(screen.getByRole('button', { name: 'Mumbai' }));
    expect(screen.getByLabelText(/^latitude$/i)).toHaveValue('18.922');
    expect(screen.getByLabelText(/^longitude$/i)).toHaveValue('72.8347');
    expect(screen.getByLabelText(/location label/i)).toHaveValue('Colaba Waterfront, Mumbai');

    await user.click(screen.getByRole('button', { name: /create event/i }));
    await waitFor(() => {
      expect(capturedPosts).toHaveLength(1);
    });
    expect(capturedPosts[0]).toMatchObject({
      code: 'GEO-01',
      latitude: 18.922,
      longitude: 72.8347,
      locationLabel: 'Colaba Waterfront, Mumbai'
    });

    // In edit mode on a pinned event, Clear pin removes coordinates and sends null to clear DB pin
    renderAdminApp(`/admin/events/${existingPinned.id}/edit`, fetchMock);
    await waitFor(() => {
      expect(screen.getByDisplayValue('PIN-01')).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/^latitude$/i)).toHaveValue('18.922');

    await user.click(screen.getByRole('button', { name: /clear pin/i }));
    expect(screen.getByLabelText(/^latitude$/i)).toHaveValue('');
    expect(screen.getByLabelText(/^longitude$/i)).toHaveValue('');
    expect(screen.getByLabelText(/location label/i)).toHaveValue('');

    const saveButtons = screen.getAllByRole('button', { name: /save changes/i });
    await user.click(saveButtons[saveButtons.length - 1]!);
    await waitFor(() => {
      expect(capturedPuts).toHaveLength(1);
    });
    expect(capturedPuts[0]).toMatchObject({
      latitude: null,
      longitude: null,
      locationLabel: null
    });
  });
});
