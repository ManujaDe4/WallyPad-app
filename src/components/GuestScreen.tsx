import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  MAX_PROFILE_NAME_LENGTH,
  createProfile,
  listProfiles,
  validateProfileName,
  type GuestProfile,
} from '../lib/profiles';
import { DEFAULT_AVATAR_ID } from '../lib/avatars';
import Avatar, { AvatarPicker } from './Avatar';

type Props = {
  onSelect: (profile: GuestProfile) => void;
};

const ArrowIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" width={22} height={22} aria-hidden="true">
    <path d="M7 17 17 7M8 7h9v9" />
  </svg>
);

export default function GuestScreen({ onSelect }: Props) {
  const screenRef = useRef<HTMLElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const [profiles] = useState<GuestProfile[]>(() => listProfiles());
  const hasProfiles = profiles.length > 0;
  const [isCreating, setIsCreating] = useState(!hasProfiles);
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(DEFAULT_AVATAR_ID);
  const [error, setError] = useState('');

  // Same fixed, non-scrolling layout as the old sign-in screen: lock the page
  // and follow the visual viewport so the keyboard never hides the form.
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
    window.scrollTo(0, 0);
    return () => {
      root.classList.remove('auth-locked');
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
    };
  }, []);

  const openCreate = () => {
    setError('');
    setName('');
    setAvatar(DEFAULT_AVATAR_ID);
    setIsCreating(true);
    window.setTimeout(() => nameInputRef.current?.focus(), 0);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const problem = validateProfileName(name);
    if (problem) {
      setError(problem);
      nameInputRef.current?.focus();
      return;
    }
    try {
      onSelect(createProfile(name, avatar));
    } catch (createError) {
      setError(
        createError instanceof Error ? createError.message : 'Could not create the profile.',
      );
    }
  };

  const showList = hasProfiles && !isCreating;

  return (
    <main className="auth-screen guest-screen" aria-label="Choose a WallyPad profile" ref={screenRef}>
      <div className="auth-hero">
        <h1 className="auth-headline" id="guest-title">
          <span className="auth-line-1">{showList ? 'WHO’S' : hasProfiles ? 'NEW' : 'WELCOME TO'}</span>
          <span className="auth-line-2">{showList ? 'USING THIS?' : hasProfiles ? 'PROFILE.' : 'WALLYPAD.'}</span>
        </h1>
        <p className="auth-sub">
          {showList
            ? 'Pick your profile to continue.'
            : 'Just a name. No email or password needed.'}
        </p>
      </div>

      <section className="auth-form-card" aria-labelledby="guest-title">
        {showList ? (
          <div className="guest-picker">
            <ul className="guest-list">
              {profiles.map((profile) => (
                <li key={profile.id}>
                  <button
                    type="button"
                    className="guest-option"
                    onClick={() => onSelect(profile)}
                  >
                    <Avatar avatar={profile.avatar} name={profile.name} />
                    <span className="guest-option-name">{profile.name}</span>
                    <span className="guest-option-arrow" aria-hidden="true"><ArrowIcon /></span>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="auth-secondary-btn" onClick={openCreate}>
              + New profile
            </button>
            <p className="guest-note">Profiles are saved only on this device.</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <div className="form-group">
              <label htmlFor="guest-name">Your name</label>
              <input
                id="guest-name"
                ref={nameInputRef}
                type="text"
                autoComplete="given-name"
                maxLength={MAX_PROFILE_NAME_LENGTH}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setError('');
                }}
                placeholder="e.g., Manuja"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'guest-name-error' : undefined}
              />
            </div>

            <AvatarPicker value={avatar} onChange={setAvatar} />

            <div className="auth-message-slot" aria-live="polite">
              {error ? (
                <div className="auth-message-card auth-error" id="guest-name-error">{error}</div>
              ) : null}
            </div>

            <button type="submit" className="auth-submit-btn">
              <span>{hasProfiles ? 'Create profile' : 'Continue as guest'}</span>
              <span className="auth-submit-icon"><ArrowIcon /></span>
            </button>
            {hasProfiles && (
              <button
                type="button"
                className="auth-secondary-btn"
                onClick={() => {
                  setError('');
                  setIsCreating(false);
                }}
              >
                Back to profiles
              </button>
            )}
            <p className="guest-note">
              Your data is saved only in this browser on this device. Clearing
              site data deletes it.
            </p>
          </form>
        )}
      </section>
    </main>
  );
}
