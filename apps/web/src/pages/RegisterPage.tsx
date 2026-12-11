import { useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, UnknownOutcomeError } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { AlertIcon } from '../components/Icons.tsx';
import { LIMITS, validateAuthFields, type AuthFieldErrors } from '../lib/validation.ts';

export function RegisterPage() {
  const { api, announce } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightRef = useRef(false);

  const emailId = useId();
  const emailErrId = useId();
  const passwordId = useId();
  const passwordHintId = useId();
  const passwordErrId = useId();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlightRef.current) {
      return;
    }

    const validationErrors = validateAuthFields(email, password);
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setFormError('Fix the highlighted fields before continuing.');
      return;
    }

    setFieldErrors({});
    setFormError(null);
    inFlightRef.current = true;
    setIsSubmitting(true);

    try {
      const createdUser = await api.register(email.trim().toLowerCase(), password);
      announce('Account created. Redirecting to sign in.');
      navigate('/login', {
        replace: true,
        state: {
          prefilledEmail: createdUser.email,
          notice: 'Account created. Sign in with your new credentials.'
        }
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'EMAIL_EXISTS') {
          setFieldErrors({ email: err.message });
          setFormError(err.message);
        } else {
          setFieldErrors({
            email: err.fieldErrors?.email,
            password: err.fieldErrors?.password
          });
          setFormError(err.message);
        }
      } else if (err instanceof UnknownOutcomeError) {
        setFormError(err.message);
      } else {
        setFormError('Unable to create your account right now. Please try again.');
      }
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <section
        aria-labelledby="register-heading"
        className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs sm:p-8"
      >
        <h1 id="register-heading" className="text-2xl font-medium tracking-tight text-stone-900">
          Create an attendee account
        </h1>
        <p className="mt-1.5 text-sm text-stone-600">
          Register with your email to browse upcoming events and book seats.
        </p>

        {formError ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-900"
          >
            <AlertIcon className="mt-0.5 shrink-0 text-red-700" />
            <span>{formError}</span>
          </div>
        ) : null}

        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor={emailId} className="block text-sm font-medium text-stone-800">
              Email address
            </label>
            <input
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
              className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
              placeholder="asha@example.com"
            />
            {fieldErrors.email ? (
              <p id={emailErrId} className="mt-1.5 text-xs font-medium text-red-700">
                {fieldErrors.email}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor={passwordId} className="block text-sm font-medium text-stone-800">
              Password
            </label>
            <input
              id={passwordId}
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={LIMITS.passwordMin}
              maxLength={LIMITS.passwordMax}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={fieldErrors.password ? 'true' : undefined}
              aria-describedby={
                fieldErrors.password ? `${passwordHintId} ${passwordErrId}` : passwordHintId
              }
              className="mt-1.5 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 aria-[invalid=true]:border-red-600"
            />
            <p id={passwordHintId} className="mt-1.5 text-xs text-stone-500">
              Use {LIMITS.passwordMin} to {LIMITS.passwordMax} characters.
            </p>
            {fieldErrors.password ? (
              <p id={passwordErrId} className="mt-1 text-xs font-medium text-red-700">
                {fieldErrors.password}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
          >
            {isSubmitting ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <p className="mt-6 border-t border-stone-200 pt-4 text-sm text-stone-600">
          Already registered?{' '}
          <Link
            to="/login"
            className="font-medium text-red-700 underline underline-offset-4 hover:text-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
          >
            Sign in
          </Link>
        </p>
      </section>
    </div>
  );
}
