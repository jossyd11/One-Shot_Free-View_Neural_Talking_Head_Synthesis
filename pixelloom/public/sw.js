/*
 * PIXELLOOM service worker: makes the studio and PIXPAKO installable, load fast on repeat visits,
 * and open offline (the face/body models and characters are kept after the first download).
 *
 * Strategy by request:
 *  - Pages (navigation): network first, so a new deploy shows at once; the last copy when offline.
 *  - /assets/* (hashed file names), /avatars/* (versioned), icons, images: cache first.
 *  - MediaPipe runtime (versioned on jsDelivr): cache first. MediaPipe models and Google Fonts:
 *    stale-while-revalidate (served from cache, refreshed in the background).
 *  - PAKOENGINE's Kokoro voice library and runtime (versioned on jsDelivr): cache first.
 *  - Everything else (APIs, chat, IPFS, AI providers, range requests): straight to the network.
 */
const VERSION = 'v1';
const PAGES = `pixelloom-pages-${VERSION}`;
const STATIC = `pixelloom-static-${VERSION}`;
const VENDOR = `pixelloom-vendor-${VERSION}`;
const KEEP = [PAGES, STATIC, VENDOR];
const SHELL = ['/', '/pixpako/', '/pakoengine/', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png'];
/** Filled in by the build (vite.config.ts): every hashed JS/CSS/worker file of both pages. */
const PRECACHE = [];
const NAV_TIMEOUT_MS = 6000;
/** Old hashed files pile up across deploys; keep the newest ones only (oldest are dropped first). */
const MAX_STATIC = 160;

async function precache() {
  const pages = await caches.open(PAGES);
  await pages.addAll(SHELL).catch(() => undefined); // a flaky first visit must not block installing
  const stat = await caches.open(STATIC);
  // Only download what isn't saved yet (unchanged vendor files keep their names across deploys).
  await Promise.allSettled(
    PRECACHE.map(async (url) => {
      if (await stat.match(url)) return;
      const res = await fetch(url, { cache: 'no-cache' });
      if (res.ok) await stat.put(url, stamped(res));
    }),
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pixelloom-') && !k.startsWith('pixelloom-avatars') && !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const sameOrigin = (url) => url.origin === self.location.origin;

function isStatic(url) {
  return /^\/(assets|avatars|icons|og)\//.test(url.pathname) || url.pathname.startsWith('/pixpako/monsters/') || url.pathname === '/favicon.svg' || url.pathname === '/manifest.webmanifest';
}

function vendorKind(url) {
  if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/@mediapipe/')) return 'cache-first';
  // PAKOENGINE's free in-browser voice: the pinned Kokoro build and its WebAssembly runtime (versioned
  // paths). The voice model itself is cached by Transformers.js in its own cache.
  if (url.hostname === 'cdn.jsdelivr.net' && /^\/npm\/(kokoro-js|onnxruntime-web|@huggingface\/transformers)@\d/.test(url.pathname)) return 'cache-first';
  if (url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/mediapipe-models/')) return 'swr';
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') return 'swr';
  return null;
}

async function trim(cache, max) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

/** Copies a response with the time it was stored, so files still in use can be kept "fresh". */
function stamped(res) {
  const headers = new Headers(res.headers);
  headers.set('x-pixelloom-cached', String(Date.now()));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

const TOUCH_MS = 3 * 24 * 3600 * 1000;

async function cacheFirst(request, cacheName, event) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) {
    // Re-store files that are still used every few days, so trimming (oldest first) only drops
    // files from old deploys.
    const at = Number(hit.headers.get('x-pixelloom-cached')) || 0;
    if (cacheName === STATIC && Date.now() - at > TOUCH_MS) {
      event.waitUntil(cache.delete(request).then(() => cache.put(request, stamped(hit.clone()))).catch(() => undefined));
    }
    return hit;
  }
  const res = await fetch(request);
  if (res.ok && res.type !== 'opaque') {
    event.waitUntil(
      cache
        .put(request, stamped(res.clone()))
        .then(() => (cacheName === STATIC ? trim(cache, MAX_STATIC) : undefined))
        .catch(() => undefined),
    );
  }
  return res;
}

async function staleWhileRevalidate(request, cacheName, event) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const fresh = fetch(request)
    .then((res) => {
      if (res.ok && res.type !== 'opaque') cache.put(request, res.clone()).catch(() => undefined);
      return res;
    })
    .catch(() => undefined);
  if (hit) {
    event.waitUntil(fresh);
    return hit;
  }
  return (await fresh) ?? Response.error();
}

async function networkFirstPage(request, event) {
  const cache = await caches.open(PAGES);
  const url = new URL(request.url);
  const fallbackPath = url.pathname.startsWith('/pixpako') ? '/pixpako/' : url.pathname.startsWith('/pakoengine') ? '/pakoengine/' : '/';
  const cached = async () => (await cache.match(request, { ignoreSearch: true })) ?? (await cache.match(fallbackPath));
  const network = fetch(request).then((res) => {
    if (res.ok && res.type === 'basic') event.waitUntil(cache.put(fallbackPath === url.pathname ? fallbackPath : request, res.clone()).catch(() => undefined));
    return res;
  });
  network.catch(() => undefined); // handled below; avoid an unhandled rejection if the timeout wins
  // A slow network only falls back to the saved copy if there is one; otherwise keep waiting.
  const timeout = new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT_MS)).then(cached);
  try {
    const first = await Promise.race([network, timeout]);
    if (first) return first;
    return await network;
  } catch {
    return (await cached()) ?? Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (sameOrigin(url)) {
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/.netlify/') || url.pathname === '/sw.js') return;
    if (request.mode === 'navigate') return event.respondWith(networkFirstPage(request, event));
    if (isStatic(url)) return event.respondWith(cacheFirst(request, STATIC, event));
    return;
  }
  const kind = vendorKind(url);
  if (kind === 'cache-first') return event.respondWith(cacheFirst(request, VENDOR, event));
  if (kind === 'swr') return event.respondWith(staleWhileRevalidate(request, VENDOR, event));
});
