import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../../App.tsx';
import { Dialog } from '../Dialog.tsx';
import type { User } from '../../types/api.ts';

describe('App routing, 404, and accessible dialog keyboard/focus lifecycle (U10)', () => {
  const userObj: User = { id: 'u-1', email: 'asha@seatcue.local', role: 'user' };

  it('renders LandingPage at root / and renders 404 on unknown routes', async () => {
    const rootFetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ events: [], userLocation: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    render(
      <MemoryRouter initialEntries={['/']}>
        <AppShell fetchFn={rootFetchMock} />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { level: 1, name: /live seats/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(rootFetchMock).toHaveBeenCalledTimes(1);
    });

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

    const deniedMain = screen.getByRole('main');
    expect(within(deniedMain).getByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
    expect(within(deniedMain).getByText(/asha@seatcue\.local/i)).toBeInTheDocument();
    expect(within(deniedMain).getByText(/user/)).toBeInTheDocument();
    expect(within(deniedMain).getByText(/\/admin\/events/)).toBeInTheDocument();
    expect(
      within(deniedMain).getByRole('link', { name: /return to upcoming events/i })
    ).toHaveAttribute('href', '/events');
    expect(within(deniedMain).getByRole('link', { name: /view my bookings/i })).toHaveAttribute(
      'href',
      '/bookings'
    );

    const { unmount } = render(
      <MemoryRouter initialEntries={['/missing-route-42']}>
        <AppShell initialSession={{ user: userObj, accessToken: 'tok' }} />
      </MemoryRouter>
    );

    const allMains = screen.getAllByRole('main');
    const notFoundMain = allMains[allMains.length - 1]!;
    expect(within(notFoundMain).getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(within(notFoundMain).getByText(/\/missing-route-42/)).toBeInTheDocument();
    expect(
      within(notFoundMain).getByRole('link', { name: /go to upcoming events/i })
    ).toHaveAttribute('href', '/events');
    expect(within(notFoundMain).getByRole('link', { name: /open my bookings/i })).toHaveAttribute(
      'href',
      '/bookings'
    );
    unmount();
  });

  it('suspends Escape close and Tab focus trapping when suspendFocusTrap is true', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { rerender } = render(
      <div>
        <Dialog open onClose={onClose} title="Checkout dialog" suspendFocusTrap>
          <button type="button">Inside action</button>
        </Dialog>
        <button type="button">Outside button</button>
      </div>
    );

    const insideBtn = screen.getByRole('button', { name: 'Inside action' });
    insideBtn.focus();

    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();

    // Without focus trap, Tab from the last dialog button advances to Outside button
    await user.tab();
    expect(screen.getByRole('button', { name: 'Outside button' })).toHaveFocus();

    rerender(
      <div>
        <Dialog open onClose={onClose} title="Checkout dialog" suspendFocusTrap={false}>
          <button type="button">Inside action</button>
        </Dialog>
        <button type="button">Outside button</button>
      </div>
    );

    insideBtn.focus();
    await user.tab();
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
