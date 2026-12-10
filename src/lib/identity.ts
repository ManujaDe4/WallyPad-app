import { identityKeyPrefix } from './profiles';

const DEFAULT_PREFIX = 'wallypad_identity_';

export function getLocalMemberId(householdId: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  const prefix = identityKeyPrefix();
  const key = `${prefix}${householdId}`;
  const stored = localStorage.getItem(key);
  if (stored) return stored;
  // Data from the old RoomSplit app only ever belongs to the original profile.
  if (prefix !== DEFAULT_PREFIX) return null;
  const legacyKey = `roomsplit_identity_${householdId}`;
  const legacyValue = localStorage.getItem(legacyKey);
  if (legacyValue) {
    localStorage.setItem(key, legacyValue);
    localStorage.removeItem(legacyKey);
  }
  return legacyValue;
}

export function setLocalMemberId(householdId: string, memberId: string): void {
  const prefix = identityKeyPrefix();
  localStorage.setItem(`${prefix}${householdId}`, memberId);
  if (prefix === DEFAULT_PREFIX) {
    localStorage.removeItem(`roomsplit_identity_${householdId}`);
  }
}
