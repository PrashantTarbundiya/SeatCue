import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.tsx';
import { ShieldIcon } from '../components/Icons.tsx';

export function AccessDeniedPage() {
  const { user } = useAuth();
  const location = useLocation();

  return (
    <section
      aria-labelledby="access-denied-heading"
      className="sc-card mx-auto max-w-xl p-6 sm:p-8"
    >
      <div className="flex items-start gap-3.5 border-b border-ink pb-4">
        <ShieldIcon className="mt-1 h-5 w-5 shrink-0 text-error" />
        <div className="min-w-0">
          <h1 id="access-denied-heading" className="font-display text-2xl font-bold text-ink">
            Access denied
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-ink-2">
            Administrator permissions are required to create, update, delete, or add seats to events.
          </p>
          {user ? (
            <p className="mt-2 text-xs text-muted">
              Signed in as <span className="font-semibold text-ink-2">{user.email}</span> (role:{' '}
              <span className="font-semibold text-ink-2">{user.role}</span>) on{' '}
              <span className="font-outlier text-ink-2">{location.pathname}</span>.
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Link to="/events" className="sc-btn sc-btn-primary">
          Return to upcoming events
        </Link>
        <Link to="/bookings" className="sc-btn sc-btn-secondary">
          View My Bookings
        </Link>
      </div>
    </section>
  );
}
