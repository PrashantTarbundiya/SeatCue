import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../../App.tsx';
import { ErrorBoundary } from '../ErrorBoundary.tsx';

vi.mock('../../pages/EventsPage.tsx', () => ({
  EventsPage: () => {
    throw new Error('Simulated render crash');
  }
}));

describe('App ErrorBoundary resilience', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('catches render errors inside AppShell and shows an accessible alert fallback', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={['/events']}>
        <AppShell
          initialSession={{
            user: { id: 'u-1', email: 'asha@seatcue.local', role: 'user' },
            accessToken: 'tok-123'
          }}
        />
      </MemoryRouter>
    );

    const alert = screen.getByRole('alert');
    expect(alert).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /something went wrong/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reload page/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /return home/i })).toHaveAttribute('href', '/');
  });

  it('invokes reload handler and recovers when reset after error clears', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const onReload = vi.fn();
    let shouldThrow = true;

    function MaybeCrash() {
      if (shouldThrow) {
        throw new Error('Transient crash');
      }
      return <h1>Recovered view</h1>;
    }

    render(
      <ErrorBoundary onReload={onReload}>
        <MaybeCrash />
      </ErrorBoundary>
    );

    await user.click(screen.getByRole('button', { name: /reload page/i }));
    expect(onReload).toHaveBeenCalledTimes(1);

    shouldThrow = false;
    const homeLink = screen.getByRole('link', { name: /return home/i });
    homeLink.addEventListener('click', (event) => event.preventDefault());
    await user.click(homeLink);

    expect(screen.getByRole('heading', { name: 'Recovered view' })).toBeInTheDocument();
  });
});
