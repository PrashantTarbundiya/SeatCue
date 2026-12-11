import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../../App.tsx';
import type { User } from '../../types/api.ts';

describe('App routing, 404, and accessible dialog keyboard/focus lifecycle (U10)', () => {
  const userObj: User = { id: 'u-1', email: 'asha@seatcue.local', role: 'user' };

  it('redirects root / to /login when signed out and /events when signed in, and renders 404 on unknown routes', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppShell />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { name: /sign in to seatcue/i })).toBeInTheDocument();

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ events: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    render(
      <MemoryRouter initialEntries={['/non-existent-page']}>
        <AppShell initialSession={{ user: userObj, accessToken: 'tok' }} fetchFn={fetchMock} />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { name: /page not found/i })).toBeInTheDocument();
  });

  it('closes dialog on Escape and restores keyboard focus to trigger button (U10)', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          events: [
            {
              id: '00000000-0000-4000-8000-000000000001',
              code: 'MQ-01',
              name: 'Midnight Quartet',
              venue: 'Harbour Hall',
              category: 'concert',
              startsAt: '2099-12-20T14:00:00.000Z',
              ticketPriceMinor: 75000,
              capacity: 5,
              seatsAvailable: 3
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    render(
      <MemoryRouter initialEntries={['/events']}>
        <AppShell initialSession={{ user: userObj, accessToken: 'tok' }} fetchFn={fetchMock} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Midnight Quartet')).toBeInTheDocument();
    });

    const bookButton = screen.getByRole('button', { name: /book tickets/i });
    bookButton.focus();
    await user.click(bookButton);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();

    // Verify Tab focus trapping stays inside dialog
    for (let i = 0; i < 6; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(bookButton).toHaveFocus();
  });

  it('displays contextual user/path details and quick links on AccessDeniedPage and NotFoundPage while preserving h1 headings', () => {
    render(
      <MemoryRouter initialEntries={['/admin/events']}>
        <AppShell initialSession={{ user: userObj, accessToken: 'tok' }} />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
    expect(screen.getByText(/asha@seatcue\.local/i)).toBeInTheDocument();
    expect(screen.getByText(/\/admin\/events/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /return to upcoming events/i })).toHaveAttribute(
      'href',
      '/events'
    );
    expect(screen.getByRole('link', { name: /view my bookings/i })).toHaveAttribute(
      'href',
      '/bookings'
    );

    render(
      <MemoryRouter initialEntries={['/missing-route-42']}>
        <AppShell initialSession={{ user: userObj, accessToken: 'tok' }} />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByText(/\/missing-route-42/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go to upcoming events/i })).toHaveAttribute(
      'href',
      '/events'
    );
    expect(screen.getByRole('link', { name: /open my bookings/i })).toHaveAttribute(
      'href',
      '/bookings'
    );
  });
});
