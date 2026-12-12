import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, type AuthProviderProps } from './auth/AuthContext.tsx';
import { GuestOnly, RequireAdmin, RequireAuth } from './auth/RouteGuards.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Layout } from './components/Layout.tsx';
import { AdminBookingsPage } from './pages/AdminBookingsPage.tsx';
import { AdminEventFormPage } from './pages/AdminEventFormPage.tsx';
import { AdminEventsPage } from './pages/AdminEventsPage.tsx';
import { BookingsPage } from './pages/BookingsPage.tsx';
import { EventsPage } from './pages/EventsPage.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';
import { PaymentPage } from './pages/PaymentPage.tsx';
import { RegisterPage } from './pages/RegisterPage.tsx';

export function AppShell(props: Omit<AuthProviderProps, 'children'>) {
  return (
    <ErrorBoundary>
      <AuthProvider {...props}>
        <Layout>
          <Routes>
            <Route path="/" element={<LandingPage />} />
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
              path="/payment"
              element={
                <RequireAuth>
                  <PaymentPage />
                </RequireAuth>
              }
            />
            <Route
              path="/admin/bookings"
              element={
                <RequireAdmin>
                  <AdminBookingsPage />
                </RequireAdmin>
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
