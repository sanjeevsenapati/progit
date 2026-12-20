import { StudioItem } from './api';

const DB_NAME = 'progit-studio-offline';
const DB_VERSION = 1;
const STORE_ITEMS = 'cachedItems';
const STORE_QUEUE = 'syncQueue';
const OFFLINE_PREF_KEY = 'progit_studio_force_offline';

export interface OfflineCachedItem extends StudioItem {
  key: string; // `${owner_name}/${slug}`
  pinnedOffline: boolean;
  cachedAt: string;
  isLocalOnly?: boolean;
}

export interface OfflineSyncOp {
  id: string; // `${owner_name}/${slug}`
  action: 'create' | 'update' | 'delete';
  owner_name: string;
  slug: string;
  kind: 'doc' | 'deck' | 'file';
  title: string;
  summary: string;
  folder: string;
  content: string;
  theme: string;
  is_public: boolean;
  expected_version?: number;
  queuedAt: string;
}

export function itemKey(owner: string, slug: string): string {
  return `${owner.toLowerCase()}/${slug}`;
}

export function getForceOfflinePref(): boolean {
  try {
    return localStorage.getItem(OFFLINE_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setForceOfflinePref(val: boolean): void {
  try {
    localStorage.setItem(OFFLINE_PREF_KEY, val ? 'true' : 'false');
  } catch {}
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ITEMS)) {
        db.createObjectStore(STORE_ITEMS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function listCachedItems(): Promise<OfflineCachedItem[]> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ITEMS, 'readonly');
      const req = tx.objectStore(STORE_ITEMS).getAll();
      req.onsuccess = () => resolve((req.result as OfflineCachedItem[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getCachedItem(owner: string, slug: string): Promise<OfflineCachedItem | null> {
  try {
    const db = await openDB();
    const k = itemKey(owner, slug);
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ITEMS, 'readonly');
      const req = tx.objectStore(STORE_ITEMS).get(k);
      req.onsuccess = () => resolve((req.result as OfflineCachedItem) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function putCachedItem(item: StudioItem, pinnedOffline?: boolean, isLocalOnly?: boolean): Promise<void> {
  try {
    const existing = await getCachedItem(item.owner_name, item.slug);
    const db = await openDB();
    const record: OfflineCachedItem = {
      ...item,
      key: itemKey(item.owner_name, item.slug),
      pinnedOffline: pinnedOffline !== undefined ? pinnedOffline : Boolean(existing?.pinnedOffline),
      cachedAt: new Date().toISOString(),
      isLocalOnly: isLocalOnly ?? existing?.isLocalOnly ?? false,
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ITEMS, 'readwrite');
      tx.objectStore(STORE_ITEMS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

export async function removeCachedItem(owner: string, slug: string): Promise<void> {
  try {
    const db = await openDB();
    const k = itemKey(owner, slug);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ITEMS, 'readwrite');
      tx.objectStore(STORE_ITEMS).delete(k);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

export async function listSyncQueue(): Promise<OfflineSyncOp[]> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve((req.result as OfflineSyncOp[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function enqueueSyncOp(op: OfflineSyncOp): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(op);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeSyncOp(id: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
