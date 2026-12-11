import type { ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.tsx';
import { LogOutIcon, TicketIcon } from './Icons.tsx';

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return [
    'inline-flex min-h-9 items-center rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700',
    isActive
      ? 'bg-stone-900 text-white'
      : 'text-stone-700 hover:bg-stone-200/70 hover:text-stone-900'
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
    <div className="min-h-screen bg-[#f7f5f0] text-stone-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-stone-900 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to={isAuthenticated ? '/events' : '/login'}
              className="inline-flex items-center gap-2 rounded-lg py-1 text-base font-semibold tracking-tight text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-700 text-white">
                <TicketIcon />
              </span>
              <span>SeatCue</span>
            </Link>
            <span className="hidden text-xs text-stone-500 sm:inline">
              Box office &amp; seat inventory
            </span>
          </div>

          <nav aria-label="Primary" className="flex flex-wrap items-center gap-2">
            {isAuthenticated && user ? (
              <>
                <NavLink to="/events" className={navLinkClass}>
                  Events
                </NavLink>
                <NavLink to="/bookings" className={navLinkClass}>
                  My Bookings
                </NavLink>
                {user.role === 'admin' ? (
                  <NavLink to="/admin/events" className={navLinkClass}>
                    Admin events
                  </NavLink>
                ) : null}
                <div className="flex flex-wrap items-center gap-2 sm:border-l sm:border-stone-200 sm:pl-3">
                  <span className="max-w-44 truncate text-xs text-stone-600" title={user.email}>
                    {user.email}
                  </span>
                  {user.role === 'admin' ? (
                    <span className="rounded border border-stone-300 bg-stone-100 px-1.5 py-0.5 text-xs font-medium text-stone-700">
                      Admin
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                  >
                    <LogOutIcon className="h-4 w-4 text-stone-600" />
                    <span>Sign out</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <NavLink to="/login" className={navLinkClass}>
                  Sign in
                </NavLink>
                <NavLink to="/register" className={navLinkClass}>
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

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
