import { ui } from '../components/ui.ts';
import type { ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.tsx';
import { LogOutIcon, TicketIcon } from './Icons.tsx';

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return [
    'inline-flex min-h-9 items-center rounded-control px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-transform duration-[var(--dur-micro)] ease-out active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    isActive
      ? 'bg-accent-soft text-accent-soft-ink'
      : 'text-ink-2 hover:bg-paper-2 hover:text-ink'
  ].join(' ');
}

export function Layout({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, signOut, liveAnnouncement } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = () => {
    signOut();
    navigate('/login', {
      replace: true,
      state: { notice: 'You have been signed out.' }
    });
  };

  return (
    <div className="min-h-dvh bg-paper text-ink selection:bg-accent-soft selection:text-accent-soft-ink [scrollbar-color:var(--color-muted)_var(--color-paper)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-toast)] focus:rounded-control focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-paper"
      >
        Skip to main content
      </a>

      <header className="[&_nav_a]:max-sm:px-2 [&_nav_a]:max-[23rem]:px-1.5 [&_nav_a]:max-[23rem]:text-[0.8125rem] border-b border-ink bg-paper">
        <div className="mx-auto flex max-w-[var(--container)] flex-wrap items-center justify-between gap-2 px-4 sm:gap-4 py-3.5 sm:px-6 lg:px-10">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-control py-1 font-display text-lg sm:text-[1.375rem] font-bold tracking-tight whitespace-nowrap text-ink transition-colors duration-[var(--dur-micro)] ease-out hover:text-accent active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <TicketIcon className="size-5 shrink-0 text-accent sm:size-6" />
              <span>SeatCue</span>
            </Link>
            <span className="hidden h-4 w-px bg-rule sm:inline-block" aria-hidden="true" />
            <span className="hidden text-xs text-muted sm:inline">
              Box office &amp; seat inventory
            </span>
          </div>

          <nav aria-label="Primary" className="flex flex-wrap items-center gap-0.5 sm:gap-2 max-lg:has-[button]:w-full">
            <NavLink to="/" end className={navLinkClass}>
              Home
            </NavLink>
            {isAuthenticated && user ? (
              <>
                <NavLink to="/events" className={navLinkClass}>
                  Events
                </NavLink>
                <NavLink to="/bookings" className={navLinkClass}>
                  My Bookings
                </NavLink>
                {user.role === 'admin' ? (
                  <>
                    <NavLink to="/admin/events" className={navLinkClass}>
                      Admin events
                    </NavLink>
                    <NavLink to="/admin/bookings" className={navLinkClass}>
                      Ticket sales
                    </NavLink>
                  </>
                ) : null}
                <div className="max-lg:ml-auto max-sm:mt-2 max-sm:w-full max-sm:[&>span:first-child]:max-w-[43vw] max-sm:[&_button]:ml-auto flex flex-wrap items-center gap-2 sm:border-l sm:border-rule sm:pl-3">
                  <span className="max-w-44 truncate text-xs text-muted" title={user.email}>
                    {user.email}
                  </span>
                  {user.role === 'admin' ? (
                    <span className={`${ui.tag} border border-rule bg-paper-2 text-ink-2`}>
                      Admin
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className={`${ui.secondary} min-h-9! px-3! py-1!`}
                  >
                    <LogOutIcon className="h-4 w-4 text-muted" />
                    <span>Sign out</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <NavLink to="/login" className={navLinkClass}>
                  Sign in
                </NavLink>
                <NavLink to="/register" className={(props) => props.isActive ? navLinkClass(props) : `${navLinkClass(props)} bg-ink text-paper! hover:bg-accent!`}>
                  Register
                </NavLink>
              </>
            )}
          </nav>
        </div>
      </header>

      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {liveAnnouncement}
      </div>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-[var(--container)] px-4 py-6 sm:px-6 sm:py-8 lg:px-10"
      >
        {children}
      </main>
    </div>
  );
}
