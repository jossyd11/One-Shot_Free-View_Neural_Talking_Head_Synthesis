import type { SongEmbedding } from './features';

const DB = 'pixelloom-vibes';
const STORE = 'embeddings';

/** Clip embeddings per song (~0.4 MB for a 3-minute song), kept in this browser. */
export class EmbeddingStore {
  private db: Promise<IDBDatabase> | null = null;

  static get supported(): boolean {
    return typeof indexedDB !== 'undefined';
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'trackId' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error ?? new Error('Could not open vibe storage'));
    });
    return this.db;
  }

  private async run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const store = (await this.open()).transaction(STORE, mode).objectStore(STORE);
    return new Promise((resolve, reject) => {
      const r = fn(store);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error ?? new Error('IndexedDB error'));
    });
  }

  all(): Promise<SongEmbedding[]> {
    return this.run('readonly', (s) => s.getAll() as IDBRequest<SongEmbedding[]>);
  }

  put(e: SongEmbedding): Promise<IDBValidKey> {
    return this.run('readwrite', (s) => s.put(e));
  }

  remove(trackId: string): Promise<undefined> {
    return this.run('readwrite', (s) => s.delete(trackId));
  }
}
