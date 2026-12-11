import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth, type AuthProviderProps } from './auth/AuthContext.tsx';
import { GuestOnly, RequireAdmin, RequireAuth } from './auth/RouteGuards.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Layout } from './components/Layout.tsx';
import { AdminEventFormPage } from './pages/AdminEventFormPage.tsx';
import { AdminEventsPage } from './pages/AdminEventsPage.tsx';
import { BookingsPage } from './pages/BookingsPage.tsx';
import { EventsPage } from './pages/EventsPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';
import { RegisterPage } from './pages/RegisterPage.tsx';

function RootRedirect() {
  const { isAuthenticated } = useAuth();
  return <Navigate to={isAuthenticated ? '/events' : '/login'} replace />;
}

export function AppShell(props: Omit<AuthProviderProps, 'children'>) {
  return (
    <ErrorBoundary>
      <AuthProvider {...props}>
        <Layout>
          <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route
              path="/register"
              element={
                <GuestOnly>
                  <RegisterPage />
                </GuestOnly>
              }
            />
            <Route
              path="/login"
              element={
                <GuestOnly>
                  <LoginPage />
                </GuestOnly>
              }
            />
            <Route
              path="/events"
              element={
                <RequireAuth>
                  <EventsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/bookings"
              element={
                <RequireAuth>
                  <BookingsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/admin/events"
              element={
                <RequireAdmin>
                  <AdminEventsPage />
                </RequireAdmin>
              }
            />
            <Route
              path="/admin/events/new"
              element={
                <RequireAdmin>
                  <AdminEventFormPage mode="create" />
                </RequireAdmin>
              }
            />
            <Route
              path="/admin/events/:id/edit"
              element={
                <RequireAdmin>
                  <AdminEventFormPage mode="edit" />
                </RequireAdmin>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Layout>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}

export default App;
