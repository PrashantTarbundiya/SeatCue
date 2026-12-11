import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../../App.tsx';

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
});
