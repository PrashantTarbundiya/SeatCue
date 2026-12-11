import { Link } from 'react-router-dom';
import { ShieldIcon } from '../components/Icons.tsx';

export function AccessDeniedPage() {
  return (
    <section
      aria-labelledby="access-denied-heading"
      className="mx-auto max-w-xl rounded-xl border border-stone-200 bg-white p-6 shadow-xs sm:p-8"
    >
      <div className="flex items-start gap-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700">
          <ShieldIcon />
        </div>
        <div className="min-w-0 space-y-3">
          <h1 id="access-denied-heading" className="text-2xl font-medium tracking-tight text-stone-900">
            Access denied
          </h1>
          <p className="text-sm leading-6 text-stone-600">
            Administrator permissions are required to create, update, delete, or add seats to events.
          </p>
          <div className="pt-2">
            <Link
              to="/events"
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              Return to upcoming events
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
