import { validateAppData, type Validation } from './backup';
import type { AppData } from './types';

export interface KeyValueStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

export const STATE_KEY = 'state';

export function createMemoryStore(): KeyValueStore {
  const map = new Map<string, unknown>();
  return {
    async get(key) {
      return map.has(key) ? map.get(key) : undefined;
    },
    async set(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

export type ReadResult =
  | { status: 'empty' }
  | { status: 'ok'; data: AppData }
  | { status: 'invalid'; error: string };

export async function readAppData(store: KeyValueStore): Promise<ReadResult> {
  const raw = await store.get(STATE_KEY);
  if (raw == null) return { status: 'empty' };
  const parsed: Validation = validateAppData(raw);
  if (!parsed.ok) return { status: 'invalid', error: parsed.error };
  return { status: 'ok', data: parsed.data };
}

export async function writeAppData(store: KeyValueStore, data: AppData): Promise<void> {
  const parsed = validateAppData(data);
  if (!parsed.ok) throw new Error(parsed.error);
  await store.set(STATE_KEY, data);
}

const DB_NAME = 'marathon-planner';
const DB_STORE = 'kv';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB failed to open'));
  });
}

async function idbGet(key: string): Promise<unknown> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readonly');
    const request = tx.objectStore(DB_STORE).get(key);
    request.onsuccess = () => resolve(request.result as unknown);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB read failed'));
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    const request = tx.objectStore(DB_STORE).put(value, key);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('IndexedDB write failed'));
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    const request = tx.objectStore(DB_STORE).delete(key);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('IndexedDB delete failed'));
  });
}

function localKey(key: string): string {
  return `marathon-planner:${key}`;
}

export function createBrowserStore(): KeyValueStore {
  return {
    async get(key) {
      try {
        const value = await idbGet(key);
        if (value !== undefined) return value;
      } catch {
        /* IndexedDB unavailable. Fall through to localStorage. */
      }
      try {
        const raw = localStorage.getItem(localKey(key));
        return raw == null ? undefined : (JSON.parse(raw) as unknown);
      } catch {
        return undefined;
      }
    },
    async set(key, value) {
      try {
        await idbSet(key, value);
        localStorage.removeItem(localKey(key));
        return;
      } catch {
        localStorage.setItem(localKey(key), JSON.stringify(value));
      }
    },
    async delete(key) {
      try {
        await idbDelete(key);
      } catch {
        /* ignore */
      }
      localStorage.removeItem(localKey(key));
    },
  };
}
