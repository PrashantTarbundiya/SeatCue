import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.tsx';

export function NotFoundPage() {
  const { isAuthenticated } = useAuth();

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
      </div>

      <div className="mt-5">
        <Link to={isAuthenticated ? '/events' : '/login'} className="sc-btn sc-btn-primary">
          {isAuthenticated ? 'Go to upcoming events' : 'Go to sign in'}
        </Link>
      </div>
    </section>
  );
}
