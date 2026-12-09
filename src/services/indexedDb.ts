import {
  BlockedNumber,
  CallHistoryItem,
  Contact,
  UserProfile,
} from '../types/beamcall';

const DB_NAME = 'beamcall_offline_v2';
const DB_VERSION = 2;
const STORE_PROFILE = 'profile';
const STORE_CONTACTS = 'contacts';
const STORE_HISTORY = 'call_history';
const STORE_BLOCKED = 'blocked_numbers';

const FALLBACK_PREFIX = 'beamcall_v2_';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(STORE_PROFILE)) {
          database.createObjectStore(STORE_PROFILE, { keyPath: 'uid' });
        }
        if (!database.objectStoreNames.contains(STORE_CONTACTS)) {
          database.createObjectStore(STORE_CONTACTS, { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains(STORE_HISTORY)) {
          database.createObjectStore(STORE_HISTORY, { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains(STORE_BLOCKED)) {
          database.createObjectStore(STORE_BLOCKED, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function readFallback<T>(key: string, defaultValue: T): T {
  try {
    const raw = localStorage.getItem(FALLBACK_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : defaultValue;
  } catch {
    return defaultValue;
  }
}

function writeFallback<T>(key: string, value: T): void {
  try {
    localStorage.setItem(FALLBACK_PREFIX + key, JSON.stringify(value));
  } catch {
    return;
  }
}

async function idbGetAll<T>(storeName: string): Promise<T[] | null> {
  const database = await openDb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined | null> {
  const database = await openDb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<boolean> {
  const database = await openDb();
  if (!database) return false;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDelete(storeName: string, key: string): Promise<boolean> {
  const database = await openDb();
  if (!database) return false;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbReplaceAll<T>(storeName: string, items: T[]): Promise<boolean> {
  const database = await openDb();
  if (!database) return false;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.clear();
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getLocalProfile(uid: string): Promise<UserProfile | null> {
  const stored = await idbGet<UserProfile>(STORE_PROFILE, uid);
  if (stored && stored.uid === uid && stored.beamId) {
    return stored;
  }
  const fallback = readFallback<UserProfile | null>(`profile_${uid}`, null);
  if (fallback && fallback.uid === uid && fallback.beamId) {
    return fallback;
  }
  return null;
}

export async function saveLocalProfile(profile: UserProfile): Promise<void> {
  await idbPut(STORE_PROFILE, profile);
  writeFallback(`profile_${profile.uid}`, profile);
}

export async function getLocalContacts(ownerUid: string): Promise<Contact[]> {
  const items = await idbGetAll<Contact>(STORE_CONTACTS);
  if (items !== null) {
    return items
      .filter((c) => c.ownerUid === ownerUid)
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  return readFallback<Contact[]>(STORE_CONTACTS, [])
    .filter((c) => c.ownerUid === ownerUid)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveLocalContact(contact: Contact): Promise<void> {
  await idbPut(STORE_CONTACTS, contact);
  const current = readFallback<Contact[]>(STORE_CONTACTS, []);
  const filtered = current.filter((c) => c.id !== contact.id);
  writeFallback(STORE_CONTACTS, [...filtered, contact]);
}

export async function deleteLocalContact(contactId: string): Promise<void> {
  await idbDelete(STORE_CONTACTS, contactId);
  const current = readFallback<Contact[]>(STORE_CONTACTS, []);
  writeFallback(
    STORE_CONTACTS,
    current.filter((c) => c.id !== contactId)
  );
}

export async function replaceLocalContacts(contacts: Contact[]): Promise<void> {
  await idbReplaceAll(STORE_CONTACTS, contacts);
  writeFallback(STORE_CONTACTS, contacts);
}

export async function getLocalCallHistory(ownerUid: string): Promise<CallHistoryItem[]> {
  const items = await idbGetAll<CallHistoryItem>(STORE_HISTORY);
  if (items !== null) {
    return items
      .filter((h) => h.ownerUid === ownerUid)
      .sort((a, b) => b.startedAt - a.startedAt);
  }
  return readFallback<CallHistoryItem[]>(STORE_HISTORY, [])
    .filter((h) => h.ownerUid === ownerUid)
    .sort((a, b) => b.startedAt - a.startedAt);
}

export async function saveLocalCallHistoryItem(
  item: CallHistoryItem
): Promise<void> {
  await idbPut(STORE_HISTORY, item);
  const current = readFallback<CallHistoryItem[]>(STORE_HISTORY, []);
  const filtered = current.filter((h) => h.id !== item.id);
  writeFallback(STORE_HISTORY, [item, ...filtered]);
}

export async function replaceLocalCallHistory(
  items: CallHistoryItem[]
): Promise<void> {
  await idbReplaceAll(STORE_HISTORY, items);
  writeFallback(STORE_HISTORY, items);
}

export async function getLocalBlockedNumbers(
  ownerUid: string
): Promise<BlockedNumber[]> {
  const items = await idbGetAll<BlockedNumber>(STORE_BLOCKED);
  if (items !== null) {
    return items
      .filter((b) => b.ownerUid === ownerUid)
      .sort((a, b) => b.createdAt - a.createdAt);
  }
  return readFallback<BlockedNumber[]>(STORE_BLOCKED, [])
    .filter((b) => b.ownerUid === ownerUid)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveLocalBlockedNumber(
  item: BlockedNumber
): Promise<void> {
  await idbPut(STORE_BLOCKED, item);
  const current = readFallback<BlockedNumber[]>(STORE_BLOCKED, []);
  const filtered = current.filter(
    (b) => b.id !== item.id && b.beamId !== item.beamId
  );
  writeFallback(STORE_BLOCKED, [item, ...filtered]);
}

export async function deleteLocalBlockedNumber(blockId: string): Promise<void> {
  await idbDelete(STORE_BLOCKED, blockId);
  const current = readFallback<BlockedNumber[]>(STORE_BLOCKED, []);
  writeFallback(
    STORE_BLOCKED,
    current.filter((b) => b.id !== blockId)
  );
}

export async function replaceLocalBlockedNumbers(
  items: BlockedNumber[]
): Promise<void> {
  await idbReplaceAll(STORE_BLOCKED, items);
  writeFallback(STORE_BLOCKED, items);
}

async function idbClearStore(storeName: string): Promise<void> {
  const database = await openDb();
  if (!database) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = database.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Clears safe local caches (contacts, call history, blocked list mirrors) while
 * strictly preserving the user's profile/BeamID binding, auth session, and preferences.
 */
export async function clearSafeLocalCache(): Promise<void> {
  await Promise.all([
    idbClearStore(STORE_CONTACTS),
    idbClearStore(STORE_HISTORY),
    idbClearStore(STORE_BLOCKED),
  ]);
  try {
    localStorage.removeItem(FALLBACK_PREFIX + STORE_CONTACTS);
    localStorage.removeItem(FALLBACK_PREFIX + STORE_HISTORY);
    localStorage.removeItem(FALLBACK_PREFIX + STORE_BLOCKED);
  } catch {
    return;
  }
}
