import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { createApiClient, type ApiClient } from '../api/client.ts';
import type { BookingItem, EventItem, LoginResponse, User } from '../types/api.ts';

export interface AuthSession {
  user: User;
  accessToken: string;
  expiresIn?: number;
}

export interface AuthContextValue {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  sessionNotice: string | null;
  suppressReturnPath: boolean;
  liveAnnouncement: string;
  cachedEvents: EventItem[] | null;
  cachedBookings: BookingItem[] | null;
  setCachedEvents: (events: EventItem[] | null) => void;
  setCachedBookings: (bookings: BookingItem[] | null) => void;
  api: ApiClient;
  signInWithResponse: (response: LoginResponse) => void;
  signOut: (notice?: string) => void;
  clearSessionNotice: () => void;
  announce: (message: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: ReactNode;
  initialSession?: AuthSession | null;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export function AuthProvider({
  children,
  initialSession = null,
  baseUrl,
  fetchFn,
  timeoutMs
}: AuthProviderProps) {
  const [session, setSession] = useState<AuthSession | null>(initialSession);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [suppressReturnPath, setSuppressReturnPath] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [cachedEvents, setCachedEvents] = useState<EventItem[] | null>(null);
  const [cachedBookings, setCachedBookings] = useState<BookingItem[] | null>(null);

  const userIdRef = useRef(session?.user.id);
  userIdRef.current = session?.user.id;
  const tokenRef = useRef<string | null>(initialSession?.accessToken ?? null);
  tokenRef.current = session?.accessToken ?? null;

  const announce = useCallback((message: string) => {
    setLiveAnnouncement('');
    globalThis.queueMicrotask(() => {
      setLiveAnnouncement(message);
    });
  }, []);

  const clearSessionState = useCallback((notice: string | null) => {
    tokenRef.current = null;
    setSession(null);
    setCachedEvents(null);
    setCachedBookings(null);
    setSessionNotice(notice);
  }, []);

  const handleUnauthorized = useCallback(() => {
    const expiredMessage = 'Your session has expired. Please sign in again.';
    setSuppressReturnPath(false);
    clearSessionState(expiredMessage);
    announce(expiredMessage);
  }, [announce, clearSessionState]);

  const signInWithResponse = useCallback((response: LoginResponse) => {
    tokenRef.current = response.accessToken;
    setSession({
      user: response.user,
      accessToken: response.accessToken,
      expiresIn: response.expiresIn
    });
    setSuppressReturnPath(false);
    setSessionNotice(null);
    setCachedEvents(null);
    setCachedBookings(null);
  }, []);

  const signOut = useCallback(
    (notice?: string) => {
      setSuppressReturnPath(true);
      clearSessionState(notice ?? 'You have been signed out.');
      announce('Signed out.');
    },
    [announce, clearSessionState]
  );

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
    setSuppressReturnPath(false);
  }, []);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl,
        fetchFn,
        timeoutMs,
        getUserId: () => userIdRef.current,
        getAccessToken: () => tokenRef.current,
        onUnauthorized: handleUnauthorized
      }),
    [baseUrl, fetchFn, handleUnauthorized, timeoutMs]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      accessToken: session?.accessToken ?? null,
      isAuthenticated: Boolean(session?.user && session?.accessToken),
      sessionNotice,
      suppressReturnPath,
      liveAnnouncement,
      cachedEvents,
      cachedBookings,
      setCachedEvents,
      setCachedBookings,
      api,
      signInWithResponse,
      signOut,
      clearSessionNotice,
      announce
    }),
    [
      announce,
      api,
      cachedBookings,
      cachedEvents,
      clearSessionNotice,
      liveAnnouncement,
      session,
      sessionNotice,
      signInWithResponse,
      signOut,
      suppressReturnPath
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return ctx;
}
