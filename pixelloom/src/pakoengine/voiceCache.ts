/**
 * Voice lines saved in the browser (IndexedDB), so previewing and re-exporting a post never pays
 * for, or waits on, the same line twice. Keyed by provider, voice, delivery and text.
 * Everything fails soft: without IndexedDB (private mode, old browsers) lines are simply re-fetched.
 */

const DB = 'pakoengine-voice';
const STORE = 'lines';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  dbPromise ??= new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise<T | undefined>((resolve) => {
        if (!db) return resolve(undefined);
        try {
          const req = fn(db.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

export const voiceKey = (parts: readonly (string | number)[]): string => parts.join('|');

export async function getLine(key: string): Promise<ArrayBuffer | undefined> {
  const v = await run<unknown>('readonly', (s) => s.get(key));
  return v instanceof ArrayBuffer ? v : undefined;
}

export async function putLine(key: string, data: ArrayBuffer): Promise<void> {
  await run('readwrite', (s) => s.put(data, key));
}

export async function countLines(): Promise<number> {
  return (await run<number>('readonly', (s) => s.count())) ?? 0;
}

export async function clearLines(): Promise<void> {
  await run('readwrite', (s) => s.clear());
}
