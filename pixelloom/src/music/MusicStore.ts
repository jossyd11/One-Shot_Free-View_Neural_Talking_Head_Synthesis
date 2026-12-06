import { ANALYSIS_VERSION, type TrackAnalysis } from './analysis';

export interface TrackMeta {
  id: string;
  name: string;
  size: number;
  type: string;
  addedAt: number;
  duration: number;
  analysis: TrackAnalysis | null;
  /** Set while analysing ('pending') or if analysis failed. */
  status: 'pending' | 'ready' | 'error';
  error?: string;
}

const DB = 'pixelloom-music';
const META = 'meta';
const BLOBS = 'blobs';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('IndexedDB error'));
  });
}

/**
 * Uploaded songs live in this browser only (IndexedDB): nothing is sent to a server.
 * Metadata and audio are separate stores so listing the playlist never loads the audio.
 */
export class MusicStore {
  private db: Promise<IDBDatabase> | null = null;

  static get supported(): boolean {
    return typeof indexedDB !== 'undefined';
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore(META, { keyPath: 'id' });
        r.result.createObjectStore(BLOBS);
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error ?? new Error('Could not open music storage'));
    });
    return this.db;
  }

  private async store(name: string, mode: IDBTransactionMode): Promise<IDBObjectStore> {
    return (await this.open()).transaction(name, mode).objectStore(name);
  }

  async list(): Promise<TrackMeta[]> {
    const all = (await req((await this.store(META, 'readonly')).getAll())) as TrackMeta[];
    // Re-analyse tracks saved by an older analyser version; resume interrupted ones.
    return all.map((t) =>
      t.status === 'ready' && t.analysis?.version !== ANALYSIS_VERSION ? { ...t, status: 'pending' as const, analysis: null } : t,
    );
  }

  async add(meta: TrackMeta, blob: Blob): Promise<void> {
    const db = await this.open();
    const tx = db.transaction([META, BLOBS], 'readwrite');
    tx.objectStore(META).put(meta);
    tx.objectStore(BLOBS).put(blob, meta.id);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Not enough browser storage for this song.'));
    });
  }

  async update(meta: TrackMeta): Promise<void> {
    await req((await this.store(META, 'readwrite')).put(meta));
  }

  async blob(id: string): Promise<Blob | null> {
    return ((await req((await this.store(BLOBS, 'readonly')).get(id))) as Blob | undefined) ?? null;
  }

  async remove(id: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction([META, BLOBS], 'readwrite');
    tx.objectStore(META).delete(id);
    tx.objectStore(BLOBS).delete(id);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}
