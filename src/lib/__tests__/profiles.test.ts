import { beforeEach, describe, expect, test, vi } from 'vitest';

const storageMock = vi.hoisted(() => ({
  selectDatabase: vi.fn(),
  deleteDatabase: vi.fn(async () => {}),
}));

vi.mock('../storage', () => ({
  DEFAULT_DATABASE_NAME: 'wallypad-db',
  selectDatabase: storageMock.selectDatabase,
  deleteDatabase: storageMock.deleteDatabase,
}));

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, String(value));
    },
  };
}

// Fresh module per test, so the active profile never leaks between tests.
async function loadProfiles() {
  vi.resetModules();
  return import('../profiles');
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  storageMock.selectDatabase.mockClear();
  storageMock.deleteDatabase.mockClear();
});

describe('guest profiles', () => {
  test('the first profile keeps the original database, later ones get their own', async () => {
    const { createProfile, listProfiles } = await loadProfiles();
    const first = createProfile('  Manuja  ');
    const second = createProfile('Nimal');

    expect(first.name).toBe('Manuja');
    expect(first.databaseName).toBe('wallypad-db');
    expect(second.databaseName).toBe(`wallypad-db--${second.id}`);
    expect(listProfiles().map((profile) => profile.name)).toEqual(['Manuja', 'Nimal']);
  });

  test('rejects empty, too long and duplicate names', async () => {
    const { createProfile, validateProfileName, MAX_PROFILE_NAME_LENGTH } =
      await loadProfiles();
    createProfile('Kavindu');

    expect(validateProfileName('   ')).not.toBe('');
    expect(validateProfileName('x'.repeat(MAX_PROFILE_NAME_LENGTH + 1))).not.toBe('');
    expect(validateProfileName('kavindu')).not.toBe('');
    expect(() => createProfile('KAVINDU')).toThrow();
    expect(validateProfileName('Amaya')).toBe('');
  });

  test('restores the last active profile and points storage at it', async () => {
    const first = await loadProfiles();
    const created = first.createProfile('Manuja');
    first.activateProfile(created);

    const reloaded = await loadProfiles();
    expect(reloaded.restoreActiveProfile()?.id).toBe(created.id);
    expect(storageMock.selectDatabase).toHaveBeenLastCalledWith('wallypad-db');
  });

  test('switching profiles keeps the data; nothing is restored afterwards', async () => {
    const { activateProfile, createProfile, deactivateProfile, restoreActiveProfile } =
      await loadProfiles();
    activateProfile(createProfile('Manuja'));
    deactivateProfile();

    expect(restoreActiveProfile()).toBeNull();
    expect(storageMock.deleteDatabase).not.toHaveBeenCalled();
  });

  test('deleting a profile removes its database and never reuses the original name', async () => {
    const { activateProfile, createProfile, deleteProfile, listProfiles, restoreActiveProfile } =
      await loadProfiles();
    const first = createProfile('Manuja');
    activateProfile(first);

    await deleteProfile(first.id);
    expect(storageMock.deleteDatabase).toHaveBeenCalledWith('wallypad-db');
    expect(listProfiles()).toEqual([]);
    expect(restoreActiveProfile()).toBeNull();

    const next = createProfile('Manuja');
    expect(next.databaseName).not.toBe('wallypad-db');
  });

  test('keeps the profile listed when its data could not be deleted', async () => {
    const { createProfile, deleteProfile, listProfiles } = await loadProfiles();
    const profile = createProfile('Manuja');
    storageMock.deleteDatabase.mockRejectedValueOnce(new Error('blocked'));

    await expect(deleteProfile(profile.id)).rejects.toThrow('blocked');
    expect(listProfiles()).toHaveLength(1);
  });

  test('scopes "which member am I" keys to non-original profiles', async () => {
    const { activateProfile, createProfile, identityKeyPrefix } = await loadProfiles();
    const first = createProfile('Manuja');
    const second = createProfile('Nimal');

    activateProfile(first);
    expect(identityKeyPrefix()).toBe('wallypad_identity_');
    activateProfile(second);
    expect(identityKeyPrefix()).toBe(`wallypad_identity_${second.id}_`);
  });

  test('ignores a corrupt profile list', async () => {
    localStorage.setItem('wallypad_profiles', '{not json');
    const { listProfiles } = await loadProfiles();
    expect(listProfiles()).toEqual([]);
  });
});
