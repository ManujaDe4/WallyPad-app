import { DEFAULT_DATABASE_NAME, deleteDatabase, selectDatabase } from './storage';

/**
 * A guest profile lives only on this device. Each one has its own IndexedDB
 * database, so profiles never see each other's households.
 */
export type GuestProfile = {
  id: string;
  name: string;
  createdAt: string;
  databaseName: string;
  /** A picked avatar id (see lib/avatars). Older profiles have none. */
  avatar?: string;
};

export const MAX_PROFILE_NAME_LENGTH = 40;

const PROFILES_KEY = 'wallypad_profiles';
const ACTIVE_PROFILE_KEY = 'wallypad_active_profile';
const IDENTITY_PREFIX = 'wallypad_identity_';

let activeProfile: GuestProfile | null = null;

function readItem(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    throw new Error(
      'Could not save on this device. Check that this site is allowed to store data.',
    );
  }
}

function removeItem(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to clean up if storage is unavailable.
  }
}

function isGuestProfile(value: unknown): value is GuestProfile {
  return (
    typeof value === 'object' && value !== null &&
    'id' in value && typeof value.id === 'string' && value.id !== '' &&
    'name' in value && typeof value.name === 'string' && value.name.trim() !== '' &&
    'createdAt' in value && typeof value.createdAt === 'string' &&
    'databaseName' in value && typeof value.databaseName === 'string' &&
    value.databaseName.startsWith(DEFAULT_DATABASE_NAME) &&
    (!('avatar' in value) || value.avatar === undefined || typeof value.avatar === 'string')
  );
}

/** All guest profiles on this device, oldest first. */
export function listProfiles(): GuestProfile[] {
  const raw = readItem(PROFILES_KEY);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(isGuestProfile)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function saveProfiles(profiles: GuestProfile[]): void {
  writeItem(PROFILES_KEY, JSON.stringify(profiles));
}

/** Returns an error message, or an empty string when the name can be used. */
export function validateProfileName(rawName: string, ignoreId?: string): string {
  const name = rawName.trim();
  if (!name) return 'Enter a name for this profile.';
  if (name.length > MAX_PROFILE_NAME_LENGTH) {
    return `Use ${MAX_PROFILE_NAME_LENGTH} characters or fewer.`;
  }
  const taken = listProfiles().some((profile) => (
    profile.id !== ignoreId &&
    profile.name.trim().toLowerCase() === name.toLowerCase()
  ));
  return taken ? 'A profile with that name already exists on this device.' : '';
}

export function createProfile(rawName: string, avatar?: string): GuestProfile {
  const problem = validateProfileName(rawName);
  if (problem) throw new Error(problem);
  // The very first profile on a device adopts the existing database, so data
  // saved before guest profiles existed is kept. Every later profile gets a
  // database of its own, and the original name is never handed out again.
  const isFirstEver = readItem(PROFILES_KEY) === null;
  const id = crypto.randomUUID();
  const profile: GuestProfile = {
    id,
    name: rawName.trim(),
    createdAt: new Date().toISOString(),
    databaseName: isFirstEver ? DEFAULT_DATABASE_NAME : `${DEFAULT_DATABASE_NAME}--${id}`,
    ...(avatar ? { avatar } : {}),
  };
  saveProfiles([...listProfiles(), profile]);
  return profile;
}

/** Makes this profile the one every storage call reads and writes. */
export function activateProfile(profile: GuestProfile): void {
  selectDatabase(profile.databaseName);
  activeProfile = profile;
  try {
    localStorage.setItem(ACTIVE_PROFILE_KEY, profile.id);
  } catch {
    // The profile still works for this visit; it just won't be remembered.
  }
}

/** Restores the profile that was open last time, if it still exists. */
export function restoreActiveProfile(): GuestProfile | null {
  const id = readItem(ACTIVE_PROFILE_KEY);
  const profile = id ? listProfiles().find((entry) => entry.id === id) : undefined;
  if (!profile) return null;
  activateProfile(profile);
  return profile;
}

/** Leaves the current profile without touching its data. */
export function deactivateProfile(): void {
  activeProfile = null;
  removeItem(ACTIVE_PROFILE_KEY);
}

/** Permanently deletes a profile and everything it saved on this device. */
export async function deleteProfile(profileId: string): Promise<void> {
  const profile = listProfiles().find((entry) => entry.id === profileId);
  if (!profile) return;
  await deleteDatabase(profile.databaseName);
  saveProfiles(listProfiles().filter((entry) => entry.id !== profileId));
  if (activeProfile?.id === profileId || readItem(ACTIVE_PROFILE_KEY) === profileId) {
    deactivateProfile();
  }
  const prefix = identityPrefixFor(profile);
  if (prefix !== IDENTITY_PREFIX) {
    try {
      const keys: string[] = [];
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key?.startsWith(prefix)) keys.push(key);
      }
      keys.forEach(removeItem);
    } catch {
      // Leftover identity keys are harmless: they point at deleted households.
    }
  }
}

function identityPrefixFor(profile: GuestProfile | null): string {
  // The original database keeps the original keys, so existing admin rights
  // in shared rooms still apply after the switch to guest profiles.
  if (!profile || profile.databaseName === DEFAULT_DATABASE_NAME) return IDENTITY_PREFIX;
  return `${IDENTITY_PREFIX}${profile.id}_`;
}

/** The localStorage prefix for "which member am I" keys in the open profile. */
export function identityKeyPrefix(): string {
  return identityPrefixFor(activeProfile);
}
