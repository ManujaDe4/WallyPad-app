import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type { Household, LocalIdentity, Space, SpaceAccent } from '../types';

interface WallyPadDatabase extends DBSchema {
  appState: {
    key: string;
    value: Household;
  };
  spaces: {
    key: string;
    value: Space;
  };
  settings: {
    key: string;
    value: string;
  };
}

const LEGACY_DATABASE_NAME = 'roomsplit-db';
const LEGACY_MIGRATION_KEY = '__legacyDatabaseMigrated';

/** The original database. The first guest profile on a device keeps using it. */
export const DEFAULT_DATABASE_NAME = 'wallypad-db';
const DATABASE_NAME_PATTERN = /^wallypad-db(--[A-Za-z0-9-]{1,64})?$/;

let activeDatabaseName = DEFAULT_DATABASE_NAME;
const connections = new Map<string, Promise<IDBPDatabase<WallyPadDatabase>>>();

function openWallyPadDatabase(name: string): Promise<IDBPDatabase<WallyPadDatabase>> {
  let opened: IDBPDatabase<WallyPadDatabase> | undefined;
  const forget = () => {
    if (connections.get(name) === promise) connections.delete(name);
  };
  const promise = openDB<WallyPadDatabase>(name, 2, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('appState')) {
        db.createObjectStore('appState');
      }
      if (!db.objectStoreNames.contains('spaces')) db.createObjectStore('spaces');
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
    },
    // Another tab wants to delete or upgrade this database: let it.
    blocking() {
      opened?.close();
      forget();
    },
    terminated() {
      forget();
    },
  }).then(async (db) => {
    opened = db;
    // Only the original database can hold data from the old RoomSplit app.
    if (name === DEFAULT_DATABASE_NAME) await migrateLegacyDatabase(db);
    return db;
  });
  promise.catch(forget);
  return promise;
}

function getDatabase(): Promise<IDBPDatabase<WallyPadDatabase>> {
  const name = activeDatabaseName;
  let connection = connections.get(name);
  if (!connection) {
    connection = openWallyPadDatabase(name);
    connections.set(name, connection);
  }
  return connection;
}

/** Points every storage call at one guest profile's database. */
export function selectDatabase(name: string): void {
  if (!DATABASE_NAME_PATTERN.test(name)) {
    throw new Error('This profile has an invalid storage name.');
  }
  activeDatabaseName = name;
}

/** Closes and permanently deletes one profile's database. */
export async function deleteDatabase(name: string): Promise<void> {
  if (!DATABASE_NAME_PATTERN.test(name)) {
    throw new Error('This profile has an invalid storage name.');
  }
  const connection = connections.get(name);
  connections.delete(name);
  if (connection) {
    try {
      (await connection).close();
    } catch {
      // The connection never opened, so there is nothing to close.
    }
  }
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => {
      reject(request.error ?? new Error('Could not delete this profile\'s data.'));
    };
    request.onblocked = () => {
      reject(new Error(
        'WallyPad is open in another tab or window. Close it there, then try again.',
      ));
    };
  });
}

async function hasLegacyDatabase(): Promise<boolean> {
  if (typeof indexedDB.databases === 'function') {
    const databases = await indexedDB.databases();
    return databases.some((entry) => entry.name === LEGACY_DATABASE_NAME);
  }
  return new Promise((resolve, reject) => {
    let missing = false;
    const request = indexedDB.open(LEGACY_DATABASE_NAME);
    request.onupgradeneeded = (event) => {
      if (event.oldVersion === 0) {
        missing = true;
        request.transaction?.abort();
      }
    };
    request.onsuccess = () => {
      request.result.close();
      resolve(true);
    };
    request.onerror = () => {
      if (missing && request.error?.name === 'AbortError') {
        resolve(false);
        return;
      }
      reject(request.error ?? new Error('Could not inspect legacy local storage.'));
    };
  });
}

async function migrateLegacyDatabase(
  targetDb: IDBPDatabase<WallyPadDatabase>,
): Promise<void> {
  if (await targetDb.get('settings', LEGACY_MIGRATION_KEY) === 'true') return;
  if (!await hasLegacyDatabase()) {
    await targetDb.put('settings', 'true', LEGACY_MIGRATION_KEY);
    return;
  }

  const legacyDb = await openDB<WallyPadDatabase>(LEGACY_DATABASE_NAME);
  try {
    for (const storeName of ['appState', 'spaces', 'settings'] as const) {
      const sourceTransaction = legacyDb.transaction(storeName, 'readonly');
      const keys = await sourceTransaction.store.getAllKeys();
      const values = await sourceTransaction.store.getAll();
      await sourceTransaction.done;

      const targetTransaction = targetDb.transaction(storeName, 'readwrite');
      for (let index = 0; index < keys.length; index += 1) {
        const key = keys[index];
        if (await targetTransaction.store.get(key) === undefined) {
          await targetTransaction.store.put(values[index], key);
        }
      }
      await targetTransaction.done;
    }
    await targetDb.put('settings', 'true', LEGACY_MIGRATION_KEY);
  } finally {
    legacyDb.close();
  }
}

export async function loadHousehold(): Promise<Household | null> {
  const db = await getDatabase();
  const activeId = await db.get('settings', 'activeSpaceId');
  if (activeId) {
    const activeSpace = await db.get('spaces', activeId);
    if (activeSpace) return activeSpace.household;
  }
  return (await db.get('appState', 'current')) ?? null;
}

/**
 * Saves a household into its Space. Pass the Space it was edited in: another
 * tab may have opened a different Space since, and falling back to whichever
 * is open now would overwrite that one.
 */
export async function saveHousehold(household: Household, spaceId?: string): Promise<void> {
  const db = await getDatabase();
  const transaction = db.transaction(['appState', 'spaces', 'settings'], 'readwrite');
  const activeId = await transaction.objectStore('settings').get('activeSpaceId');
  const targetId = spaceId || activeId;
  if (!targetId || targetId === activeId) {
    await transaction.objectStore('appState').put(household, 'current');
  }
  if (targetId) {
    const targetSpace = await transaction.objectStore('spaces').get(targetId);
    if (targetSpace) {
      await transaction.objectStore('spaces').put(
        { ...targetSpace, name: household.name, household },
        targetId,
      );
    }
  }
  await transaction.done;
}

export async function loadSpacesIndex(): Promise<Space[]> {
  const db = await getDatabase();
  const spaces = await db.getAll('spaces');
  if (spaces.length) {
    const activeId = await db.get('settings', 'activeSpaceId');
    const activeSpace = activeId
      ? spaces.find((space) => space.id === activeId)
      : undefined;
    if (!activeSpace) {
      const selected = spaces[0];
      await db.put('settings', selected.id, 'activeSpaceId');
      await db.put('appState', selected.household, 'current');
    }
    return spaces;
  }
  const legacy = await db.get('appState', 'current');
  if (!legacy) return [];
  const migrated: Space = {
    id: crypto.randomUUID(),
    name: legacy.name,
    accent: legacy.themeAccent ?? 'cyan',
    household: legacy,
  };
  await db.put('spaces', migrated, migrated.id);
  await db.put('settings', migrated.id, 'activeSpaceId');
  return [migrated];
}

export async function loadActiveSpaceId(): Promise<string | null> {
  const db = await getDatabase();
  return (await db.get('settings', 'activeSpaceId')) ?? null;
}

export async function loadLocalIdentity(): Promise<LocalIdentity | null> {
  const db = await getDatabase();
  const stored = await db.get('settings', 'localIdentity');
  if (!stored) return null;
  let value: unknown;
  try {
    value = JSON.parse(stored) as unknown;
  } catch {
    throw new Error('Saved local identity data is invalid.');
  }
  if (
    typeof value !== 'object' || value === null ||
    !('name' in value) || typeof value.name !== 'string' ||
    !('avatar' in value) || typeof value.avatar !== 'string'
  ) {
    throw new Error('Saved local identity data is invalid.');
  }
  return { name: value.name, avatar: value.avatar };
}

export async function saveLocalIdentity(identity: LocalIdentity): Promise<void> {
  const db = await getDatabase();
  await db.put('settings', JSON.stringify(identity), 'localIdentity');
}

export async function saveSpace(
  space: Pick<Space, 'id' | 'name' | 'accent'> & { household?: Household },
): Promise<Space> {
  const db = await getDatabase();
  const previous = await db.get('spaces', space.id);
  const household = space.household ?? previous?.household ?? {
    id: space.id,
    name: space.name,
    currency: 'LKR' as const,
    members: [],
    expenses: [],
    repayments: [],
    updatedAt: new Date().toISOString().slice(0, 10),
  };
  const saved: Space = {
    id: space.id,
    name: space.name,
    accent: space.accent,
    household: { ...household, name: space.name, themeAccent: space.accent },
  };
  await db.put('spaces', saved, saved.id);
  const activeId = await db.get('settings', 'activeSpaceId');
  if (!activeId || activeId === saved.id) {
    await db.put('settings', saved.id, 'activeSpaceId');
    await db.put('appState', saved.household, 'current');
  }
  return saved;
}

export async function deleteSpace(spaceId: string): Promise<void> {
  const db = await getDatabase();
  const transaction = db.transaction(['spaces', 'settings', 'appState'], 'readwrite');
  await transaction.objectStore('spaces').delete(spaceId);
  const activeId = await transaction.objectStore('settings').get('activeSpaceId');
  if (activeId === spaceId) {
    const remaining = await transaction.objectStore('spaces').getAll();
    const next = remaining[0];
    if (next) {
      await transaction.objectStore('settings').put(next.id, 'activeSpaceId');
      await transaction.objectStore('appState').put(next.household, 'current');
    } else {
      await transaction.objectStore('settings').delete('activeSpaceId');
      await transaction.objectStore('appState').delete('current');
    }
  }
  await transaction.done;
}

export async function setActiveSpaceId(spaceId: string): Promise<void> {
  const db = await getDatabase();
  const space = await db.get('spaces', spaceId);
  if (!space) throw new Error('The selected Space could not be found.');
  const transaction = db.transaction(['settings', 'appState'], 'readwrite');
  await transaction.objectStore('settings').put(spaceId, 'activeSpaceId');
  await transaction.objectStore('appState').put(space.household, 'current');
  await transaction.done;
}

export async function updateSpaceAccent(spaceId: string, accent: SpaceAccent): Promise<void> {
  const db = await getDatabase();
  const space = await db.get('spaces', spaceId);
  if (!space) throw new Error('The selected Space could not be found.');
  await db.put('spaces', {
    ...space,
    accent,
    household: { ...space.household, themeAccent: accent },
  }, spaceId);
  if (await db.get('settings', 'activeSpaceId') === spaceId) {
    await db.put('appState', { ...space.household, themeAccent: accent }, 'current');
  }
}
