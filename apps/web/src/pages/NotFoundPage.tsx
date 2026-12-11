import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.tsx';

export function NotFoundPage() {
  const { isAuthenticated, user } = useAuth();
  const location = useLocation();

  return (
    <section
      aria-labelledby="not-found-heading"
      className="sc-card mx-auto max-w-xl p-6 sm:p-8"
    >
      <div className="border-b border-ink pb-4">
        <p className="font-outlier text-sm text-muted">404</p>
        <h1 id="not-found-heading" className="mt-1 font-display text-2xl font-bold text-ink">
          Page not found
        </h1>
        <p className="mt-1.5 text-sm leading-6 text-ink-2">
          The SeatCue address you opened does not exist.
        </p>
        <p className="mt-2 text-xs text-muted">
          Requested path: <span className="font-outlier text-ink-2">{location.pathname}</span>
        </p>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Link to={isAuthenticated ? '/events' : '/login'} className="sc-btn sc-btn-primary">
          {isAuthenticated ? 'Go to upcoming events' : 'Go to sign in'}
        </Link>
        {isAuthenticated ? (
          <>
            <Link to="/bookings" className="sc-btn sc-btn-secondary">
              Open My Bookings
            </Link>
            {user?.role === 'admin' ? (
              <Link to="/admin/events" className="sc-btn sc-btn-secondary">
                Manage events
              </Link>
            ) : null}
          </>
        ) : (
          <Link to="/register" className="sc-btn sc-btn-secondary">
            Create an account
          </Link>
        )}
      </div>
    </section>
  );
}
