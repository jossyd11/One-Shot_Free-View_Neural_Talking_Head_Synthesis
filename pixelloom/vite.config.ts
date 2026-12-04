import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const page = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  server: { host: true, port: 5173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      // Two pages: the studio (/) and the PIXPAKO game (/pixpako/).
      input: {
        studio: page('./index.html'),
        pixpako: page('./pixpako/index.html'),
      },
      output: {
        // Separate long-lived vendor chunks so app updates don't bust the 3D/ML caches.
        manualChunks: {
          three: ['three'],
          vrm: ['@pixiv/three-vrm', 'three/examples/jsm/loaders/GLTFLoader.js'],
          mediapipe: ['@mediapipe/tasks-vision'],
        },
      },
    },
  },
});
