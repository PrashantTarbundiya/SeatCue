import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, type AuthSession } from '../../auth/AuthContext.tsx';
import { GuestOnly, RequireAuth } from '../../auth/RouteGuards.tsx';
import { Layout } from '../../components/Layout.tsx';
import { RegisterPage } from '../RegisterPage.tsx';
import { LoginPage } from '../LoginPage.tsx';

function renderAuthFlow(
  initialPath: string,
  fetchFn?: typeof fetch,
  initialSession: AuthSession | null = null
) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider fetchFn={fetchFn} initialSession={initialSession}>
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

  it('displays Account created notice instead of stale sign-out sessionNotice after Sign out -> Register -> Login', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          user: { id: 'u-2', email: 'second@seatcue.local', role: 'user' }
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    renderAuthFlow(
      '/events',
      fetchMock,
      {
        user: { id: 'u-1', email: 'asha@seatcue.local', role: 'user' },
        accessToken: 'tok-user'
      }
    );

    await user.click(screen.getByRole('button', { name: /sign out/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to seatcue/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent(/you have been signed out/i);

    await user.click(
      within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', {
        name: /^register$/i
      })
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /create an attendee account/i })).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/email address/i), 'second@seatcue.local');
    await user.type(screen.getByLabelText(/password/i), 'StrongPass123!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to seatcue/i })).toBeInTheDocument();
    });
    // Allow passive effects (useEffect) on LoginPage mount to flush before asserting final notice
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(screen.getByRole('status')).toHaveTextContent(
      /account created\. sign in with your new credentials\./i
    );
    expect(screen.getByRole('status')).not.toHaveTextContent(/signed out/i);
  });

  it('toggles password visibility via Show characters checkbox without colliding with password labels', async () => {
    const user = userEvent.setup();

    renderAuthFlow('/login');
    const loginPassword = screen.getByLabelText(/password/i);
    expect(loginPassword).toHaveAttribute('type', 'password');

    const loginToggle = screen.getByRole('checkbox', { name: /show characters/i });
    expect(loginToggle).not.toBeChecked();

    await user.click(loginToggle);
    expect(screen.getByLabelText(/password/i)).toHaveAttribute('type', 'text');

    await user.click(loginToggle);
    expect(screen.getByLabelText(/password/i)).toHaveAttribute('type', 'password');

    renderAuthFlow('/register');
    const registerPasswords = screen.getAllByLabelText(/password/i);
    const registerPassword = registerPasswords[registerPasswords.length - 1]!;
    expect(registerPassword).toHaveAttribute('type', 'password');

    const registerToggles = screen.getAllByRole('checkbox', { name: /show characters/i });
    const registerToggle = registerToggles[registerToggles.length - 1]!;
    await user.click(registerToggle);
    expect(registerPassword).toHaveAttribute('type', 'text');
  });

  it('shows non-blank helper text on RegisterPage and focuses first invalid field on validation error', async () => {
    const user = userEvent.setup();

    renderAuthFlow('/register');
    expect(screen.getByText('Use 8 to 128 characters, not all spaces.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(screen.getByLabelText(/email address/i)).toHaveFocus();

    await user.type(screen.getByLabelText(/email address/i), 'asha@seatcue.local');
    await user.type(screen.getByLabelText(/password/i), '        ');
    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(screen.getByLabelText(/password/i)).toHaveFocus();

    renderAuthFlow('/login');
    const emailInputs = screen.getAllByLabelText(/email address/i);
    const loginEmail = emailInputs[emailInputs.length - 1]!;
    const passwordInputs = screen.getAllByLabelText(/password/i);
    const loginPassword = passwordInputs[passwordInputs.length - 1]!;
    const signInButtons = screen.getAllByRole('button', { name: /sign in/i });
    const signInBtn = signInButtons[signInButtons.length - 1]!;

    await user.type(loginEmail, 'not-an-email');
    await user.type(loginPassword, 'StrongPass123!');
    await user.click(signInBtn);
    expect(loginEmail).toHaveFocus();

    await user.clear(loginEmail);
    await user.type(loginEmail, 'asha@seatcue.local');
    await user.clear(loginPassword);
    await user.click(signInBtn);
    expect(loginPassword).toHaveFocus();
  });
});
