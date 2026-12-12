import { ui } from '../components/ui.ts';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.tsx';

export function NotFoundPage() {
  const { isAuthenticated, user } = useAuth();
  const location = useLocation();

  return (
    <section
      aria-labelledby="not-found-heading"
      className={ui.status}
    >
      <div className="border-b border-dashed border-rule pb-6">
        <p className="font-outlier text-3xl font-semibold leading-none text-accent">404</p>
        <h1 id="not-found-heading" className={`${ui.title} mt-3 text-[clamp(2rem,3.25vw,3rem)]!`}>
          Page not found
        </h1>
        <p className={ui.intro}>
          Check the address or use one of the links below.
        </p>
        <p className="mt-2 text-xs text-muted">
          Requested path: <span className="font-outlier text-ink-2">{location.pathname}</span>
        </p>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Link to={isAuthenticated ? '/events' : '/login'} className={ui.primary}>
          {isAuthenticated ? 'Go to upcoming events' : 'Go to sign in'}
        </Link>
        {isAuthenticated ? (
          <>
            <Link to="/bookings" className={ui.secondary}>
              Open My Bookings
            </Link>
            {user?.role === 'admin' ? (
              <Link to="/admin/events" className={ui.secondary}>
                Manage events
              </Link>
            ) : null}
          </>
        ) : (
          <Link to="/register" className={ui.secondary}>
            Create an account
          </Link>
        )}
      </div>
    </section>
  );
}
