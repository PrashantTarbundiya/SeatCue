import { ui } from '../components/ui.ts';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.tsx';
import { ShieldIcon } from '../components/Icons.tsx';

export function AccessDeniedPage() {
  const { user } = useAuth();
  const location = useLocation();

  return (
    <section
      aria-labelledby="access-denied-heading"
      className={ui.status}
    >
      <div className="grid justify-items-start gap-5 border-b border-dashed border-rule pb-6">
        <ShieldIcon className="size-14 rounded-full bg-accent-soft p-3 text-accent-soft-ink" />
        <div className="min-w-0">
          <h1 id="access-denied-heading" className={`${ui.title} text-[clamp(2rem,3.25vw,3rem)]!`}>
            Access denied
          </h1>
          <p className={ui.intro}>
            Only administrators can manage events and view ticket sales.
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
        <Link to="/events" className={ui.primary}>
          Return to upcoming events
        </Link>
        <Link to="/bookings" className={ui.secondary}>
          View My Bookings
        </Link>
      </div>
    </section>
  );
}
