import { ui } from '../components/ui.ts';
import type { ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.tsx';
import { LogOutIcon, TicketIcon } from './Icons.tsx';

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return [
    'inline-flex min-h-10 items-center rounded-control px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors duration-150 motion-safe:active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    isActive
      ? 'bg-accent-soft text-accent-soft-ink'
      : 'text-ink-2 hover:bg-accent-soft/40 hover:text-accent'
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

      <header className="[&_nav_a]:max-sm:px-2 [&_nav_a]:max-[23rem]:px-1.5 [&_nav_a]:max-[23rem]:text-[0.8125rem] border-b border-ink/15 bg-paper">
        <div className={`mx-auto max-w-[var(--container)] items-center gap-x-2 gap-y-2 px-4 py-3 sm:px-6 lg:px-10 ${isAuthenticated ? 'grid grid-cols-[auto_minmax(0,1fr)] xl:grid-cols-[auto_minmax(0,1fr)_auto]' : 'flex flex-wrap justify-between'}`}>
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to="/"
              className="group inline-flex items-center gap-2 rounded-control py-1 font-display text-lg sm:text-[1.375rem] font-bold tracking-tight whitespace-nowrap text-ink transition-colors duration-[var(--dur-micro)] ease-out hover:text-accent active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-ink text-accent-soft sm:size-9 sm:rounded-control motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:-rotate-12"><TicketIcon className="size-5 sm:size-7" /></span>
              <span>SeatCue</span>
            </Link>
          </div>

          <nav aria-label="Primary" className={`flex flex-wrap items-center gap-1 sm:gap-2 max-[23rem]:gap-0 ${isAuthenticated ? 'col-span-full row-start-2 border-t border-rule pt-2 xl:col-span-1 xl:col-start-2 xl:row-start-1 xl:justify-center xl:border-0 xl:pt-0 max-sm:justify-between' : ''}`}>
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
                  <div className="flex items-center gap-1 border-rule max-[32rem]:w-full max-[32rem]:justify-center max-[32rem]:border-t max-[32rem]:pt-1 min-[32rem]:ml-1 min-[32rem]:border-l min-[32rem]:pl-2 sm:gap-2">
                    <NavLink to="/admin/events" className={navLinkClass}>
                      Admin events
                    </NavLink>
                    <NavLink to="/admin/bookings" className={navLinkClass}>
                      Ticket sales
                    </NavLink>
                  </div>
                ) : null}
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
          {isAuthenticated && user ? (
            <div className="flex min-w-0 items-center gap-2 justify-self-end sm:gap-3">
              <span className="hidden max-w-36 truncate sm:inline xl:max-w-44 text-xs text-muted" title={user.email}>
                {user.email}
              </span>
              {user.role === 'admin' ? (
                <span className={`${ui.tag} bg-accent-soft text-accent-soft-ink max-[22rem]:hidden`}>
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
          ) : null}
        </div>
      </header>

      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {liveAnnouncement}
      </div>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-[var(--container)] px-4 pt-5 pb-10 sm:px-6 sm:pt-6 lg:px-10 lg:pb-14"
      >
        {children}
      </main>
    </div>
  );
}
