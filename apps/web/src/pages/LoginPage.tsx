import { ui } from '../components/ui.ts';
import jazzPoster from '../assets/seatcue-jazz.jpg';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { FeedbackBanner } from '../components/FeedbackBanner.tsx';
import {
  getSafeReturnPath,
  LIMITS,
  validateAuthFields,
  type AuthFieldErrors
} from '../lib/validation.ts';

interface LoginLocationState {
  prefilledEmail?: string;
  notice?: string;
  from?: string;
}

export function LoginPage() {
  const { api, signInWithResponse, sessionNotice, clearSessionNotice, announce } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const routeState = (location.state as LoginLocationState | null) ?? null;
  const initialNotice = routeState?.notice ?? sessionNotice ?? null;

  const [email, setEmail] = useState(routeState?.prefilledEmail ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState<string | null>(initialNotice);
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightRef = useRef(false);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const emailId = useId();
  const emailErrId = useId();
  const passwordId = useId();
  const passwordErrId = useId();

  useEffect(() => {
    if (routeState?.prefilledEmail) {
      setEmail(routeState.prefilledEmail);
    }
    if (routeState?.notice) {
      setNotice(routeState.notice);
      clearSessionNotice();
    }
  }, [clearSessionNotice, routeState?.prefilledEmail, routeState?.notice]);

  useEffect(() => {
    if (sessionNotice && !routeState?.notice) {
      setNotice(sessionNotice);
      clearSessionNotice();
    }
  }, [clearSessionNotice, routeState?.notice, sessionNotice]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlightRef.current) {
      return;
    }

    const validationErrors = validateAuthFields(email, password);
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setFormError('Fix the highlighted fields before signing in.');
      if (validationErrors.email) {
        emailInputRef.current?.focus();
      } else if (validationErrors.password) {
        passwordInputRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setFormError(null);
    inFlightRef.current = true;
    setIsSubmitting(true);

    try {
      const response = await api.login(email.trim().toLowerCase(), password);
      clearSessionNotice();
      signInWithResponse(response);
      announce('Signed in to SeatCue.');
      const targetPath = getSafeReturnPath(routeState?.from);
      navigate(targetPath, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors({
          email: err.fieldErrors?.email,
          password: err.fieldErrors?.password
        });
        setFormError(err.message);
      } else if (err instanceof UnknownOutcomeError) {
        setFormError(err.message);
      } else {
        setFormError('Unable to sign in right now. Please try again.');
      }
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className={ui.auth}>
      <section aria-labelledby="login-heading" className="min-w-0 self-center p-[clamp(1.25rem,3.5vw,4rem)] lg:col-start-1 lg:row-start-1">
        <div className="border-b border-rule pb-5">
          <h1 id="login-heading" className={`${ui.title} text-[clamp(2rem,3.25vw,3rem)]!`}>
            Sign in to SeatCue
          </h1>
          <p className={ui.intro}>
            Book tickets and manage your reservations.
          </p>
        </div>

        {notice && !formError ? (
          <FeedbackBanner variant="info" className="mt-5">
            <span>{notice}</span>
          </FeedbackBanner>
        ) : null}

        {formError ? (
          <FeedbackBanner variant="error" className="mt-5">
            <span>{formError}</span>
          </FeedbackBanner>
        ) : null}

        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-5">
          <div>
            <label htmlFor={emailId} className="block text-sm font-semibold text-ink">
              Email address
            </label>
            <input
              ref={emailInputRef}
              id={emailId}
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={LIMITS.emailMax}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={fieldErrors.email ? 'true' : undefined}
              aria-describedby={fieldErrors.email ? emailErrId : undefined}
              className={`${ui.input} mt-1.5`}
              placeholder="asha@example.com"
            />
            <p
              id={fieldErrors.email ? emailErrId : undefined}
              className="mt-1 text-xs font-semibold text-error empty:hidden"
            >
              {fieldErrors.email ?? ''}
            </p>
          </div>

          <div>
            <label htmlFor={passwordId} className="block text-sm font-semibold text-ink">
              Password
            </label>
            <input
              ref={passwordInputRef}
              id={passwordId}
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              minLength={LIMITS.passwordMin}
              maxLength={LIMITS.passwordMax}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={fieldErrors.password ? 'true' : undefined}
              aria-describedby={fieldErrors.password ? passwordErrId : undefined}
              className={`${ui.input} mt-1.5`}
            />
            <label className="mt-2 inline-flex min-h-8 cursor-pointer items-center gap-2 text-sm font-semibold text-ink-2">
              <input
                type="checkbox"
                checked={showPassword}
                onChange={(e) => setShowPassword(e.target.checked)}
                className="h-4 w-4 rounded border-muted accent-accent"
              />
              <span>Show characters</span>
            </label>
            <p
              id={fieldErrors.password ? passwordErrId : undefined}
              className="mt-1 text-xs font-semibold text-error empty:hidden"
            >
              {fieldErrors.password ?? ''}
            </p>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className={`${ui.primary} min-h-12! w-full`}
          >
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 border-t border-dashed border-rule pt-5 text-center text-sm text-ink-2">
          Need an account?{' '}
          <Link to="/register" className={ui.link}>
            Register
          </Link>
        </p>
      </section>
      <img src={jazzPoster} alt="" className={ui.authPoster} />
    </div>
  );
}
