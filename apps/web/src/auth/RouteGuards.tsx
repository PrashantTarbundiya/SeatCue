import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext.tsx';
import { getSafeReturnPath } from '../lib/validation.ts';
import { AccessDeniedPage } from '../pages/AccessDeniedPage.tsx';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { isAuthenticated, sessionNotice, suppressReturnPath } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          ...(suppressReturnPath ? {} : { from: `${location.pathname}${location.search}` }),
          notice: sessionNotice ?? undefined
        }}
      />
    );
  }

  return <>{children}</>;
}

export function RequireAdmin({ children }: { children: ReactNode }) {
  const { isAuthenticated, user, sessionNotice, suppressReturnPath } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          ...(suppressReturnPath ? {} : { from: `${location.pathname}${location.search}` }),
          notice: sessionNotice ?? undefined
        }}
      />
    );
  }

  if (user?.role !== 'admin') {
    return <AccessDeniedPage />;
  }

  return <>{children}</>;
}

export function GuestOnly({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const location = useLocation();

  if (isAuthenticated) {
    const from = (location.state as { from?: unknown } | null)?.from;
    return <Navigate to={getSafeReturnPath(from)} replace />;
  }

  return <>{children}</>;
}
