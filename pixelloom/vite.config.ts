import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: true, port: 5173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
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
