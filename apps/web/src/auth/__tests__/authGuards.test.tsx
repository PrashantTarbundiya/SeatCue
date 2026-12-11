import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '../AuthContext.tsx';
import { GuestOnly, RequireAdmin, RequireAuth } from '../RouteGuards.tsx';
import { Layout } from '../../components/Layout.tsx';
import type { User } from '../../types/api.ts';

function ProtectedProbe() {
  const { api, cachedEvents, setCachedEvents } = useAuth();
  return (
    <div>
      <h1>Events view</h1>
      <p data-testid="cached-count">{cachedEvents ? cachedEvents.length : 'cleared'}</p>
      <button
        type="button"
        onClick={() =>
          setCachedEvents([
            {
              id: 'evt-cached',
              code: 'CC-01',
              name: 'Cached Event',
              venue: 'Hall',
              category: 'concert',
              startsAt: '2099-12-20T14:00:00.000Z',
              ticketPriceMinor: 50000,
              capacity: 10,
              seatsAvailable: 5
            }
          ])
        }
      >
        Seed cache
      </button>
      <button type="button" onClick={() => void api.listEvents().catch(() => {})}>
        Fetch events
      </button>
    </div>
  );
}

function LoginStub() {
  const { sessionNotice, cachedEvents } = useAuth();
  return (
    <div>
      <h1>Sign in</h1>
      <p data-testid="login-cache">{cachedEvents === null ? 'null' : 'present'}</p>
      {sessionNotice ? <p role="alert">{sessionNotice}</p> : null}
    </div>
  );
}

function renderGuardedRoutes(options: {
  initialEntry: string;
  initialSession?: { user: User; accessToken: string } | null;
  fetchFn?: typeof fetch;
}) {
  return render(
    <MemoryRouter initialEntries={[options.initialEntry]}>
      <AuthProvider initialSession={options.initialSession} fetchFn={options.fetchFn}>
        <Layout>
          <Routes>
            <Route
              path="/login"
              element={
                <GuestOnly>
                  <LoginStub />
                </GuestOnly>
              }
            />
            <Route
              path="/register"
              element={
                <GuestOnly>
                  <h1>Register</h1>
                </GuestOnly>
              }
            />
            <Route
              path="/events"
              element={
                <RequireAuth>
                  <ProtectedProbe />
                </RequireAuth>
              }
            />
            <Route
              path="/admin/events"
              element={
                <RequireAdmin>
                  <h1>Admin catalogue</h1>
                </RequireAdmin>
              }
            />
            <Route
              path="/admin/events/new"
              element={
                <RequireAdmin>
                  <h1>Create event</h1>
                </RequireAdmin>
              }
            />
            <Route
              path="/admin/events/:id/edit"
              element={
                <RequireAdmin>
                  <h1>Edit event</h1>
                </RequireAdmin>
              }
            />
          </Routes>
        </Layout>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('Auth guards, navigation visibility and 401 session expiry (U09, U12)', () => {
  const regularUser: User = { id: 'u-1', email: 'asha@seatcue.local', role: 'user' };
  const adminUser: User = { id: 'a-1', email: 'admin@seatcue.local', role: 'admin' };

  it('redirects unauthenticated visitors from protected routes to /login', () => {
    renderGuardedRoutes({ initialEntry: '/events' });
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('redirects signed-in users away from /login and /register to /events', () => {
    renderGuardedRoutes({
      initialEntry: '/register',
      initialSession: { user: regularUser, accessToken: 'tok-user' }
    });
    expect(screen.getByRole('heading', { name: 'Events view' })).toBeInTheDocument();
  });

  it('hides admin navigation for regular users and shows explicit Access Denied on /admin/* (U09)', () => {
    renderGuardedRoutes({
      initialEntry: '/admin/events',
      initialSession: { user: regularUser, accessToken: 'tok-user' }
    });

    expect(screen.queryByRole('link', { name: /admin/i })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /access denied/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Admin catalogue' })).not.toBeInTheDocument();
  });

  it('shows admin navigation and permits admin routes for admin users', () => {
    renderGuardedRoutes({
      initialEntry: '/admin/events',
      initialSession: { user: adminUser, accessToken: 'tok-admin' }
    });

    expect(screen.getByRole('link', { name: /admin/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Admin catalogue' })).toBeInTheDocument();
  });

  it('clears session and navigates to /login with a clear message when a protected request returns 401 (U12)', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({ error: { code: 'INVALID_TOKEN', message: 'Token expired.' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );

    renderGuardedRoutes({
      initialEntry: '/events',
      initialSession: { user: regularUser, accessToken: 'expired-tok' },
      fetchFn: fetchMock
    });

    await user.click(screen.getByRole('button', { name: 'Seed cache' }));
    expect(screen.getByTestId('cached-count')).toHaveTextContent('1');

    await user.click(screen.getByRole('button', { name: 'Fetch events' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/session has expired/i);
    expect(screen.getByTestId('login-cache')).toHaveTextContent('null');
  });
});
