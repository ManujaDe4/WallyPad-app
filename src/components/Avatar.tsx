import { AVATAR_IDS, avatarUrl } from '../lib/avatars';

type AvatarProps = {
  /** A picked avatar id, an emoji from older versions, or nothing. */
  avatar?: string;
  name: string;
  className?: string;
};

/**
 * Shows a person's picked avatar. Falls back to an emoji saved by older
 * versions, then to the first letter of their name.
 */
export default function Avatar({ avatar, name, className = 'avatar-circle' }: AvatarProps) {
  const url = avatarUrl(avatar);
  if (url) {
    return (
      <span className={`${className} has-avatar-img`} aria-hidden="true">
        <img src={url} alt="" width={96} height={96} draggable={false} />
      </span>
    );
  }
  return (
    <span className={className} aria-hidden="true">
      {avatar?.trim() || name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

type PickerProps = {
  value: string;
  onChange: (avatar: string) => void;
  /** Visible label for the group. */
  label?: string;
};

export function AvatarPicker({ value, onChange, label = 'Choose your avatar' }: PickerProps) {
  return (
    <fieldset className="avatar-picker">
      <legend>{label}</legend>
      <div className="avatar-grid" role="radiogroup" aria-label={label}>
        {AVATAR_IDS.map((id, index) => {
          const selected = id === value;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`Avatar ${index + 1}`}
              tabIndex={selected || (!value && index === 0) ? 0 : -1}
              className={`avatar-option ${selected ? 'selected' : ''}`}
              onClick={() => onChange(id)}
              onKeyDown={(event) => {
                const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
                if (!step) return;
                event.preventDefault();
                const next = AVATAR_IDS[(index + step + AVATAR_IDS.length) % AVATAR_IDS.length];
                onChange(next);
                const grid = event.currentTarget.parentElement;
                window.requestAnimationFrame(() => {
                  grid?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
                });
              }}
            >
              <img src={avatarUrl(id) ?? ''} alt="" width={96} height={96} draggable={false} />
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
