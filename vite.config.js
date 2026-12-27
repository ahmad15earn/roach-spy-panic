import { defineConfig } from 'vite';

// Relative base keeps the build portable across GitHub Pages, Vercel and local previews.
export default defineConfig({
  base: './',
  server: { host: '0.0.0.0', port: 5173 },
  preview: { host: '0.0.0.0', port: 4173 },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1200,
    sourcemap: false,
  },
});
