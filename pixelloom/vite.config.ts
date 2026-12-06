import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/**
 * Share cards need absolute image URLs. Netlify sets URL (the production address) and
 * DEPLOY_PRIME_URL (branch / preview address) at build time; locally the links stay relative.
 */
const siteUrl = (): Plugin => ({
  name: 'pixelloom-site-url',
  transformIndexHtml: (html) => {
    const env = process.env;
    const url = (env.CONTEXT === 'production' ? env.URL : (env.DEPLOY_PRIME_URL ?? env.URL)) ?? '';
    return html.replaceAll('%SITE_URL%', url.replace(/\/+$/, ''));
  },
});

/**
 * Writes the list of built JS/CSS/worker files into dist/sw.js, so an installed app has both
 * pages available offline right after the first visit. The list changes every deploy, which also
 * makes the browser pick up the new service worker.
 */
const precacheList = (): Plugin => ({
  name: 'pixelloom-precache',
  apply: 'build',
  closeBundle() {
    const dist = fileURLToPath(new URL('./dist', import.meta.url));
    const files = readdirSync(join(dist, 'assets'))
      .filter((f) => /\.(js|css)$/.test(f))
      .sort()
      .map((f) => `/assets/${f}`);
    const swPath = join(dist, 'sw.js');
    const sw = readFileSync(swPath, 'utf8');
    if (!sw.includes('const PRECACHE = [];')) throw new Error('sw.js: PRECACHE placeholder not found');
    writeFileSync(swPath, sw.replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(files)};`));
  },
});

const page = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [siteUrl(), precacheList()],
  server: { host: true, port: 5173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      // Three pages: the studio (/), the PIXPAKO game (/pixpako/) and PAKOENGINE (/pakoengine/).
      input: {
        studio: page('./index.html'),
        pixpako: page('./pixpako/index.html'),
        pakoengine: page('./pakoengine/index.html'),
      },
      output: {
        // Separate long-lived vendor chunks so app updates don't bust the 3D/ML caches.
        manualChunks: {
          three: ['three'],
          // GLTFLoader is separate from three-vrm so the PIXPAKO page doesn't download VRM code.
          gltf: ['three/examples/jsm/loaders/GLTFLoader.js', 'three/examples/jsm/libs/meshopt_decoder.module.js'],
          vrm: ['@pixiv/three-vrm'],
          mediapipe: ['@mediapipe/tasks-vision'],
        },
      },
    },
  },
});
