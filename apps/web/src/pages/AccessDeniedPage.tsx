import { Link } from 'react-router-dom';
import { ShieldIcon } from '../components/Icons.tsx';

export function AccessDeniedPage() {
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
        </div>
      </div>

      <div className="mt-5">
        <Link to="/events" className="sc-btn sc-btn-primary">
          Return to upcoming events
        </Link>
      </div>
    </section>
  );
}
