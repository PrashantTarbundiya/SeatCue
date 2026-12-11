import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.tsx';

export function NotFoundPage() {
  const { isAuthenticated } = useAuth();

  return (
    <section
      aria-labelledby="not-found-heading"
      className="mx-auto max-w-xl rounded-2xl border border-stone-200 bg-white p-6 shadow-xs sm:p-8"
    >
      <p className="font-mono text-xs font-medium text-stone-500">404</p>
      <h1 id="not-found-heading" className="mt-1 text-2xl font-medium tracking-tight text-stone-900">
        Page not found
      </h1>
      <p className="mt-2 text-sm leading-6 text-stone-600">
        The SeatCue address you opened does not exist.
      </p>
      <div className="mt-5">
        <Link
          to={isAuthenticated ? '/events' : '/login'}
          className="inline-flex min-h-10 items-center justify-center rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
        >
          {isAuthenticated ? 'Go to upcoming events' : 'Go to sign in'}
        </Link>
      </div>
    </section>
  );
}
