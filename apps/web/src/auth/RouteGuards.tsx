import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext.tsx';
import { AccessDeniedPage } from '../pages/AccessDeniedPage.tsx';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { isAuthenticated, sessionNotice } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          from: `${location.pathname}${location.search}`,
          notice: sessionNotice ?? undefined
        }}
      />
    );
  }

  return <>{children}</>;
}

export function RequireAdmin({ children }: { children: ReactNode }) {
  const { isAuthenticated, user, sessionNotice } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          from: `${location.pathname}${location.search}`,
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
  if (isAuthenticated) {
    return <Navigate to="/events" replace />;
  }
  return <>{children}</>;
}
