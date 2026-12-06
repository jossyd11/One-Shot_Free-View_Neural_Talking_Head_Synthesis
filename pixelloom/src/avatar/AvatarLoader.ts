import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import { candidateUrls, isGlb, sourceKey, type AvatarSource } from './assetSource';
import { GlbAvatar } from './GlbAvatar';
import { VrmAvatar } from './VrmAvatar';
import type { Avatar } from './Avatar';

export const MAX_AVATAR_BYTES = 150 * 1024 * 1024;
const CACHE_NAME = 'pixelloom-avatars-v1';
const CONNECT_TIMEOUT_MS = 20_000;
const STALL_TIMEOUT_MS = 30_000;

export interface LoadProgress {
  loaded: number;
  total: number | null;
  /** Host currently being downloaded from. */
  host: string;
  cached: boolean;
}

export interface FetchOptions {
  gateway: string;
  signal?: AbortSignal;
  onProgress?: (p: LoadProgress) => void;
  maxBytes?: number;
}

const cacheKey = (src: AvatarSource): string => `https://cache.pixelloom.invalid/${encodeURIComponent(sourceKey(src))}`;

/** IPFS content is immutable, so it can be cached forever. Plain URLs are never cached. */
async function cacheGet(src: AvatarSource): Promise<ArrayBuffer | null> {
  if (src.kind !== 'ipfs' || typeof caches === 'undefined') return null;
  try {
    const hit = await (await caches.open(CACHE_NAME)).match(cacheKey(src));
    return hit ? await hit.arrayBuffer() : null;
  } catch {
    return null;
  }
}

async function cachePut(src: AvatarSource, bytes: ArrayBuffer): Promise<void> {
  if (src.kind !== 'ipfs' || typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(cacheKey(src), new Response(bytes, { headers: { 'content-type': 'model/gltf-binary' } }));
  } catch {
    /* quota exceeded or private mode: caching is best-effort */
  }
}

export async function clearAvatarCache(): Promise<void> {
  if (typeof caches !== 'undefined') await caches.delete(CACHE_NAME);
}

/** Streams a URL with progress, a size cap, and connect/stall timeouts. */
async function download(
  url: string,
  outer: AbortSignal | undefined,
  maxBytes: number,
  onProgress: (loaded: number, total: number | null) => void,
): Promise<ArrayBuffer> {
  const ctrl = new AbortController();
  const abort = (): void => ctrl.abort();
  outer?.addEventListener('abort', abort, { once: true });
  let timer = setTimeout(abort, CONNECT_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, credentials: 'omit', redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || null;
    if (total && total > maxBytes) throw new Error(`File is ${(total / 1e6).toFixed(0)} MB (limit ${maxBytes / 1e6} MB).`);
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      clearTimeout(timer);
      timer = setTimeout(abort, STALL_TIMEOUT_MS);
      const { value, done } = await reader.read();
      if (done) break;
      loaded += value.byteLength;
      if (loaded > maxBytes) throw new Error(`File is larger than ${maxBytes / 1e6} MB.`);
      chunks.push(value);
      onProgress(loaded, total);
    }
    const out = new Uint8Array(loaded);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.byteLength;
    }
    return out.buffer;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', abort);
  }
}

/** Downloads an avatar, trying each gateway in turn. IPFS results are cached. */
export async function fetchAvatarBytes(src: AvatarSource, opts: FetchOptions): Promise<{ bytes: ArrayBuffer; cached: boolean; url: string }> {
  const cached = await cacheGet(src);
  if (cached && isGlb(cached)) {
    opts.onProgress?.({ loaded: cached.byteLength, total: cached.byteLength, host: 'cache', cached: true });
    return { bytes: cached, cached: true, url: 'cache' };
  }
  const errors: string[] = [];
  const urls = candidateUrls(src, opts.gateway);
  // Files on this site get a second try: a dropped mobile connection shouldn't mean "failed".
  if (urls.length === 1 && urls[0]!.startsWith('/')) urls.push(urls[0]!);
  for (const [i, url] of urls.entries()) {
    if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const host = url.startsWith('/') ? 'this site' : new URL(url).host;
    if (i > 0 && url === urls[i - 1]) {
      if (/HTTP 4\d\d/.test(errors.at(-1) ?? '')) break; // missing, not flaky
      await new Promise((r) => setTimeout(r, 800));
    }
    try {
      const bytes = await download(url, opts.signal, opts.maxBytes ?? MAX_AVATAR_BYTES, (loaded, total) =>
        opts.onProgress?.({ loaded, total, host, cached: false }),
      );
      // Verify content before trusting it (and before it can poison the cache).
      if (!isGlb(bytes)) throw new Error('not a .glb/.vrm file');
      void cachePut(src, bytes);
      return { bytes, cached: false, url };
    } catch (err) {
      if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      errors.push(`${host}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`Could not download the avatar. ${errors.join(' · ')}`);
}

/** Parses GLB bytes into the right avatar type (VRM if it carries VRM metadata, else plain GLB). */
export async function createAvatar(bytes: ArrayBuffer): Promise<Avatar> {
  if (!isGlb(bytes)) throw new Error('This is not a binary glTF (.glb / .vrm) file.');
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(bytes, '');
  return gltf.userData.vrm ? VrmAvatar.fromGltf(gltf) : new GlbAvatar(gltf);
}
