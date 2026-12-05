import type { CSSProperties, FormEvent } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getSupabaseClient } from '../lib/cloudSync';

type Props = {
  startupError: string;
  onClearStartupError: () => void;
};

type AuthFailure = {
  message: string;
  code?: string;
};

const RESEND_COOLDOWN_SECONDS = 60;

function authRedirectUrl(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

/** Turns raw Supabase Auth errors into short, actionable copy. */
function failureText(error: AuthFailure): string {
  const message = error.message.trim();
  const haystack = `${error.code ?? ''} ${message}`.toLowerCase();

  if (haystack.includes('rate limit') || haystack.includes('too many')) {
    return 'Too many emails sent. Please wait a few minutes and try again.';
  }
  if (
    haystack.includes('already registered') ||
    haystack.includes('already been registered') ||
    haystack.includes('already exists') ||
    haystack.includes('user_already_exists')
  ) {
    return 'That email already has a WallyPad account. Switch to Sign In.';
  }
  if (haystack.includes('not confirmed') || haystack.includes('email_not_confirmed')) {
    return 'This email is not confirmed yet. Resend the confirmation email below.';
  }
  if (haystack.includes('invalid login credentials')) {
    return 'Email or password is incorrect.';
  }
  if (
    haystack.includes('weak') ||
    haystack.includes('password should be') ||
    haystack.includes('password is too short')
  ) {
    return 'Password is too weak. Use at least 8 characters.';
  }
  if (
    haystack.includes('invalid email') ||
    haystack.includes('unable to validate email') ||
    haystack.includes('invalid format')
  ) {
    return 'That email address does not look valid.';
  }
  if (haystack.includes('signups not allowed') || haystack.includes('signup is disabled')) {
    return 'New sign-ups are disabled for this project.';
  }
  if (haystack.includes('failed to fetch') || haystack.includes('network')) {
    return 'Network error. Check your connection and try again.';
  }
  return message || 'Could not authenticate. Please try again.';
}

function needsConfirmation(error: AuthFailure): boolean {
  const haystack = `${error.code ?? ''} ${error.message}`.toLowerCase();
  return haystack.includes('not confirmed') || haystack.includes('email_not_confirmed');
}

function isRateLimited(error: AuthFailure): boolean {
  const haystack = `${error.code ?? ''} ${error.message}`.toLowerCase();
  return haystack.includes('rate limit') || haystack.includes('too many');
}

/**
 * Removes auth tokens (implicit-flow hash or PKCE `code`/`error` params) from the
 * address bar. `?join=` and `?snapshot=` parameters are left untouched.
 */
function stripAuthParamsFromUrl(): void {
  const { hash, search, pathname } = window.location;
  const params = new URLSearchParams(search);
  const authKeys = ['code', 'error', 'error_code', 'error_description'];
  const hadAuthSearch = authKeys.some((key) => params.has(key));
  if (!hash && !hadAuthSearch) return;

  authKeys.forEach((key) => params.delete(key));
  const nextSearch = params.toString();
  window.history.replaceState(
    {},
    document.title,
    `${pathname}${nextSearch ? `?${nextSearch}` : ''}`,
  );
}

function safeSupabaseClient() {
  try {
    return getSupabaseClient();
  } catch {
    return null;
  }
}

export default function AuthScreen({
  startupError,
  onClearStartupError,
}: Props) {
  const screenRef = useRef<HTMLElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const slotRef = useRef(0);
  const confirmRef = useRef<HTMLDivElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  const [isSignUp, setIsSignUp] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingEmail, setPendingEmail] = useState('');
  const [isResending, setIsResending] = useState(false);
  const [resendError, setResendError] = useState('');
  const [resendSent, setResendSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  const isConfirming = pendingEmail !== '';

  // Lock document scrolling while this screen is mounted, and keep the on-screen
  // height in step with the visual viewport so the soft keyboard cannot push the
  // form out of view.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('auth-locked');

    const screen = screenRef.current;
    const updateViewport = () => {
      if (!screen) return;
      const height = window.visualViewport?.height ?? window.innerHeight;
      screen.style.setProperty('--auth-vh', `${Math.round(height)}px`);
      screen.dataset.compact = height < 480 ? 'true' : 'false';
      screen.dataset.tight = height < 400 ? 'true' : 'false';
    };

    updateViewport();
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', updateViewport);
    viewport?.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    // Belt and braces: catches viewport changes that fire no resize event.
    const rootObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateViewport);
    rootObserver?.observe(document.documentElement);
    // Some embedded browsers and desktop resize paths fire no event at all; a
    // cheap poll keeps the screen exactly the size of the visible area.
    const poll = window.setInterval(updateViewport, 400);
    window.scrollTo(0, 0);

    return () => {
      window.clearInterval(poll);
      root.classList.remove('auth-locked');
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
      rootObserver?.disconnect();
    };
  }, []);

  // Clean the session tokens out of the address bar once the confirmation link
  // has been consumed by supabase-js.
  useEffect(() => {
    stripAuthParamsFromUrl();
    const supabase = safeSupabaseClient();
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) stripAuthParamsFromUrl();
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Give the card the height of its tallest state so revealing the Full Name
  // field cannot shift the headline, the toggle or the submit button.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;

    const apply = () => {
      const form = card.querySelector<HTMLElement>('form');
      const styles = getComputedStyle(card);
      const padding =
        (Number.parseFloat(styles.paddingTop) || 0) +
        (Number.parseFloat(styles.paddingBottom) || 0);
      const field = card.querySelector<HTMLElement>('.form-group');

      if (field) {
        const margin = Number.parseFloat(getComputedStyle(field).marginBottom) || 0;
        slotRef.current = field.getBoundingClientRect().height + margin;
      }

      // Measure the form, not the card: the card is a flex item and flexbox may
      // compress it, which makes its own height report the compressed value.
      card.style.minHeight = '0px';
      const natural = form
        ? form.getBoundingClientRect().height + padding
        : card.scrollHeight;
      // In Sign In there is no Full Name field, so reserve its height. In the
      // confirmation panel there is no form at all.
      const reserve = field && !isSignUp ? slotRef.current : 0;
      card.style.minHeight = `${Math.round(natural + reserve)}px`;
    };

    apply();
    let timer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(apply, 60);
    };
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    void document.fonts?.ready.then(schedule);

    const form = card.querySelector<HTMLElement>('form');
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    if (form && observer) observer.observe(form);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      observer?.disconnect();
    };
  }, [isSignUp, isConfirming]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(
      () => setCooldown((value) => Math.max(0, value - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    if (isConfirming) confirmRef.current?.focus();
  }, [isConfirming]);

  const switchMode = (nextIsSignUp: boolean) => {
    setIsSignUp(nextIsSignUp);
    setError('');
    setMessage('');
    setResendError('');
    setResendSent(false);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setError('');
    setMessage('');
    setResendError('');
    setResendSent(false);
    onClearStartupError();

    const cleanEmail = email.trim();
    if (isSignUp && !fullName.trim()) {
      setError('Enter your full name.');
      return;
    }
    if (!cleanEmail) {
      setError('Enter your email address.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = getSupabaseClient();
      if (isSignUp) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: { full_name: fullName.trim() },
            emailRedirectTo: authRedirectUrl(),
          },
        });
        if (signUpError) {
          setError(failureText(signUpError));
          if (isRateLimited(signUpError)) setCooldown(RESEND_COOLDOWN_SECONDS);
          return;
        }
        if (!data.session) {
          setPendingEmail(cleanEmail);
          setMessage(`Confirmation link sent to ${cleanEmail}.`);
          setCooldown(RESEND_COOLDOWN_SECONDS);
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInError) {
          setError(failureText(signInError));
          if (needsConfirmation(signInError)) {
            setPendingEmail(cleanEmail);
            setCooldown(0);
          } else if (isRateLimited(signInError)) {
            setCooldown(RESEND_COOLDOWN_SECONDS);
          }
          return;
        }
      }
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? failureText({ message: submitError.message })
          : 'Could not authenticate. Please try again.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!pendingEmail || isResending || cooldown > 0) return;

    setIsResending(true);
    setResendError('');
    setResendSent(false);

    try {
      const supabase = getSupabaseClient();
      const { error: resendFailure } = await supabase.auth.resend({
        type: 'signup',
        email: pendingEmail,
        options: { emailRedirectTo: authRedirectUrl() },
      });
      if (resendFailure) {
        setResendError(failureText(resendFailure));
        if (isRateLimited(resendFailure)) setCooldown(RESEND_COOLDOWN_SECONDS);
        return;
      }
      setResendSent(true);
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (resendException) {
      setResendError(
        resendException instanceof Error
          ? failureText({ message: resendException.message })
          : 'Could not resend the email. Please try again.',
      );
    } finally {
      setIsResending(false);
    }
  };

  const handleDifferentEmail = () => {
    setPendingEmail('');
    setResendError('');
    setResendSent(false);
    setError('');
    setMessage('');
    setCooldown(0);
    // The form only exists after the next render, so focus on the following frame.
    window.setTimeout(() => emailInputRef.current?.focus(), 0);
  };

  const resendLabel = isResending
    ? 'Resending…'
    : cooldown > 0
      ? `Resend email in ${cooldown}s`
      : 'Resend email';

  return (
    <main className="auth-screen" aria-label="WallyPad sign-in" ref={screenRef}>
      {/* Large two-line hero headline */}
      <div className="auth-hero">
        <h1 className="auth-headline" id="auth-title">
          <span className="auth-line-1">{isSignUp ? 'CREATE' : 'WELCOME'}</span>
          <span className="auth-line-2">{isSignUp ? 'YOUR ACCOUNT.' : 'BACK.'}</span>
        </h1>
        <p className="auth-sub">
          {isSignUp
            ? 'A better way to keep your household in balance.'
            : 'Sign in to continue to your household.'}
        </p>
      </div>

      {isConfirming ? (
        <section className="auth-form-card" aria-labelledby="auth-title">
          <div className="auth-confirm" ref={confirmRef} tabIndex={-1}>
            <p className="auth-confirm-label">Confirmation email sent to</p>
            <p className="auth-confirm-email">{pendingEmail}</p>
            <p className="auth-confirm-hint">
              Open the link in that email to finish setting up. It can take a minute
              or two — check your spam or junk folder too.
            </p>

            <div className="auth-message-slot" aria-live="polite">
              {resendError ? (
                <div className="auth-message-card auth-error">{resendError}</div>
              ) : resendSent ? (
                <div className="auth-message-card auth-success">
                  Email sent again. Check your inbox.
                </div>
              ) : null}
            </div>

            <button
              type="button"
              className="auth-submit-btn"
              onClick={() => void handleResend()}
              disabled={isResending || cooldown > 0}
            >
              <span>{resendLabel}</span>
              {!isResending && cooldown === 0 && (
                <span className="auth-submit-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" width={22} height={22}>
                    <path d="M7 17 17 7M8 7h9v9" />
                  </svg>
                </span>
              )}
            </button>
            <button type="button" className="auth-secondary-btn" onClick={handleDifferentEmail}>
              Use a different email
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Mode toggle — segmented pill control */}
          <div
            className="segmented auth-mode-toggle"
            role="group"
            aria-label="Authentication mode"
            style={{ '--n': 2, '--i': isSignUp ? 1 : 0 } as CSSProperties}
          >
            <span className="seg-thumb" aria-hidden="true" />
            <button
              type="button"
              className={`seg-btn ${!isSignUp ? 'active' : ''}`}
              aria-pressed={!isSignUp}
              onClick={() => switchMode(false)}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`seg-btn ${isSignUp ? 'active' : ''}`}
              aria-pressed={isSignUp}
              onClick={() => switchMode(true)}
            >
              Create Account
            </button>
          </div>

          {/* Auth form card */}
          <section className="auth-form-card" aria-labelledby="auth-title" ref={cardRef}>
            <form onSubmit={(event) => void handleSubmit(event)} noValidate>
              {isSignUp && (
                <div className="form-group">
                  <label htmlFor="auth-full-name">Full Name</label>
                  <input
                    id="auth-full-name"
                    type="text"
                    autoComplete="name"
                    maxLength={80}
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    placeholder="e.g., Manuja Perera"
                  />
                </div>
              )}
              <div className="form-group">
                <label htmlFor="auth-email">Email</label>
                <input
                  id="auth-email"
                  ref={emailInputRef}
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                />
              </div>
              <div className="form-group">
                <label htmlFor="auth-password">Password</label>
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                />
              </div>

              {/* Fixed-height slot: a message can never push the layout */}
              <div className="auth-message-slot" aria-live="polite">
                {error || startupError ? (
                  <div className="auth-message-card auth-error">
                    {error || startupError}
                  </div>
                ) : message ? (
                  <div className="auth-message-card auth-success">{message}</div>
                ) : null}
              </div>

              {/* Full-width primary button with circular arrow glyph */}
              <button
                type="submit"
                className="auth-submit-btn"
                disabled={isSubmitting}
              >
                <span>
                  {isSubmitting
                    ? 'Please wait…'
                    : isSignUp
                      ? 'Create Account'
                      : 'Sign In'}
                </span>
                {!isSubmitting && (
                  <span className="auth-submit-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" width={22} height={22}>
                      <path d="M7 17 17 7M8 7h9v9" />
                    </svg>
                  </span>
                )}
              </button>
            </form>
          </section>
        </>
      )}
    </main>
  );
}
