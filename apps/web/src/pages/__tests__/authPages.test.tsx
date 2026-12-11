import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../../auth/AuthContext.tsx';
import { GuestOnly, RequireAuth } from '../../auth/RouteGuards.tsx';
import { Layout } from '../../components/Layout.tsx';
import { RegisterPage } from '../RegisterPage.tsx';
import { LoginPage } from '../LoginPage.tsx';

function renderAuthFlow(initialPath: string, fetchFn?: typeof fetch) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider fetchFn={fetchFn}>
        <Layout>
          <Routes>
            <Route
              path="/register"
              element={
                <GuestOnly>
                  <RegisterPage />
                </GuestOnly>
              }
            />
            <Route
              path="/login"
              element={
                <GuestOnly>
                  <LoginPage />
                </GuestOnly>
              }
            />
            <Route
              path="/events"
              element={
                <RequireAuth>
                  <h1>Upcoming events</h1>
                </RequireAuth>
              }
            />
          </Routes>
        </Layout>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('Register and Login pages (U01)', () => {
  it('registers a user and navigates to /login with email prefilled and feedback notice', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          user: { id: 'u-1', email: 'asha@seatcue.local', role: 'user' }
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    renderAuthFlow('/register', fetchMock);

    await user.type(screen.getByLabelText(/email/i), 'Asha@SeatCue.local');
    await user.type(screen.getByLabelText(/password/i), 'StrongPass123!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in/i })).toBeInTheDocument();
    });

    expect(screen.getByLabelText(/email/i)).toHaveValue('asha@seatcue.local');
    expect(screen.getByRole('status')).toHaveTextContent(/account created/i);
  });

  it('preserves typed email on INVALID_CREDENTIALS and completes login into /events', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'INVALID_CREDENTIALS',
              message: 'Invalid email or password.'
            }
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            accessToken: 'jwt-in-memory',
            expiresIn: 3600,
            user: { id: 'u-1', email: 'asha@seatcue.local', role: 'user' }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    renderAuthFlow('/login', fetchMock);

    const emailInput = screen.getByLabelText(/email/i);
    const passwordInput = screen.getByLabelText(/password/i);

    await user.type(emailInput, 'asha@seatcue.local');
    await user.type(passwordInput, 'WrongPass123!');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/invalid email or password/i);
    });
    expect(screen.getByLabelText(/email/i)).toHaveValue('asha@seatcue.local');

    await user.clear(passwordInput);
    await user.type(passwordInput, 'CorrectPass123!');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Upcoming events' })).toBeInTheDocument();
    });
  });
});
